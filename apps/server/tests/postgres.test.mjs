import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Pool} from 'pg'
import {buildApp} from '../dist/api.js'
import {migrate,reconcile} from '../dist/store.js'

const connectionString=process.env.AEK_TEST_DATABASE_URL
test('PostgreSQL 隔离、审批竞争、证据撤销、幂等、对账及审计', {skip:!connectionString},async t=>{
  const schema='aek_test_'+randomUUID().replaceAll('-','')
  const admin=new Pool({connectionString})
  await admin.query('CREATE SCHEMA '+schema)
  const db=new Pool({connectionString,options:'-c search_path='+schema})
  t.after(async()=>{
    await db.end()
    await admin.query('DROP SCHEMA '+schema+' CASCADE')
    await admin.end()
  })
  await migrate(db)
  await migrate(db)
  const repository='owner/test',workflow='.github/workflows/test.yml'
  const bindings=[{org:'team',admin:'admin',repository,workflow}]
  let attempt=1, status='passed',fail=false
  const published=[]
  const provider={
    verify:async()=>({status,attempt,reason:'result',url:'',authors:['writer'],branch:'feature'}),
    publish:async v=>{if(fail)throw Error();published.push(v)}
  }
  const app=buildApp({db,bindings,provider,authenticate:async id=>({
    id:id==='other'?'admin':id,org:id==='other'?'another':'team',github:id,kind:id==='bot'?'service':'human'
  })})
  t.after(()=>app.close())
  const call=async(id,method,path,payload,expected=200)=>{
    const response=await app.inject({method,url:'/api/projects'+path,payload,headers:{authorization:'Bearer '+id}})
    assert.equal(response.statusCode,expected,response.body)
    return response.json()
  }
  assert.equal((await app.inject({url:'/api/projects'})).statusCode,401)
  const members=['admin','dev','alice','bob','carol','bot','writer','audit'].map(id=>({id,roles:id==='admin'?['admin']:id==='dev'?['developer','approver']:id==='audit'?['auditor']:['approver']}))
  const project={name:'项目',repository,workflow,risk:'regulated',required:2,ttlHours:3,retentionDays:30,members}
  await call('dev','POST','',project,403)
  const p=await call('admin','POST','',project)
  const root='/'+p.id, list=root+'/runs',run=list+'/job',decide=run+'/decisions'
  assert.deepEqual(await call('other','GET',''),[])
  await call('other','GET',list,undefined,404)
  const sha='f'.repeat(40)
  const input={sha,id:'job',eventId:'e1',sequence:1,version:0,branch:'feature',ciRunId:'1',requirements:sha,contract:sha,tree:sha,config:sha,
     profiles:['typescript'],review:sha,reviewPassed:true,localReady:true,stages:{requirements:'passed',spec:'passed',design:'passed',plan:'passed',implement:'passed',verify:'passed',review:'passed',deliver:'active',learn:'pending'},implementers:['dev']}
  for(const change of [{implementers:[]},{stages:{}},{stages:{...input.stages,review:'pending'}},{reviewPassed:false}])
    await call('dev','POST',list,{...input,...change},400)
  const initial=await call('dev','POST',list,input)
  assert.equal(initial.gate.status,'approval')
  assert.deepEqual(await call('dev','POST',list,input),initial)
  await call('dev','POST',list,{...input,sequence:5},409)
  await call('dev','POST',list,{...input,eventId:'e2',sequence:5,version:initial.version},409)
  const approval={requestId:'a',version:initial.version,decision:'approve',reason:''}
  for(const user of ['admin','dev','bot','writer']) await call(user,'POST',decide,approval,403)
  const submit=id=>app.inject({method:'POST',url:'/api/projects'+decide,payload:approval,headers:{authorization:'Bearer '+id}})
  const responses=await Promise.all(['alice','bob'].map(submit))
  assert.deepEqual(responses.map(r=>r.statusCode).sort(),[200,409])
  const first=responses.find(r=>r.statusCode===200).json()
  const winner=first.decisions[0].actor
  assert.equal(first.gate.approved,1)
  assert.equal((await call(winner,'POST',decide,approval)).gate.approved,1)
  const second=await call('carol','POST',decide,{...approval,version:first.version})
  assert.equal(second.gate.ok,true)
  const g=await call('dev','GET',run+'/gate')
  assert.equal(g.ok,true)
  assert.equal(g.sha,sha)
  fail=true
  await reconcile(db,provider)
  assert.equal(published.length,0)
  fail=false
  await db.query('UPDATE aek_publications SET retry_at=now()')
  await reconcile(db,provider)
  assert.equal(published.at(-1).status,'passed')
  status='unknown'
  const publicationState=async()=> (await db.query("SELECT expected,sent FROM aek_publications WHERE project=$1",[p.id])).rows
  const original=await publicationState()
  assert.equal((await call('dev','GET',run+'/gate')).status,'unknown')
  assert.deepEqual(await publicationState(),original)
  await call('dev','POST',run+'/refresh',{})
  await reconcile(db,provider)
  assert.equal(published.at(-1).status,'blocked')
  attempt++
  status='passed'
  const recovered=await call('dev','POST',run+'/refresh',{})
  assert.equal(recovered.gate.approved,0)
  await call('carol','POST',decide,{requestId:'reject',version:recovered.version,decision:'reject',reason:'需复查'})
  const rejected=await call('dev','GET',run+'/gate')
  assert.equal(rejected.status,'rejected')
  const revised={...input,eventId:'e2',sequence:2,version:rejected.version}
  await call('dev','POST',list,revised,409)
  const next=await call('dev','POST',list,{...revised,sha:'a'.repeat(40)})
  assert.equal(next.gate.status,'approval')
  const replay=await call(winner,'POST',decide,approval)
  assert.equal(replay.replayedDecision.actor,winner)
  assert.equal(replay.sha,next.sha)
  assert.equal(replay.gate.approved,0)
  const revision=await call('alice','POST',decide,{...approval,version:next.version,requestId:'after-reject'})
  assert.equal(revision.gate.approved,1)
  process.env.AEK_REQUIRED_JOBS='policy-revision'
  const revisedPolicy=await call('dev','GET',run+'/gate')
  assert.equal(revisedPolicy.approved,0)
  await call('admin','PUT',root,{...project,version:p.version,reason:'调整',members:members.filter(m=>m.id!=='carol')})
  await call('carol','GET',list,undefined,404)
  assert.equal((await call('dev','GET',run+'/gate')).status,'stale')
  await call('dev','POST',root+'/audit/export',{},403)
  const events=await call('audit','POST',root+'/audit/export',{})
  assert.equal(events[0].event,'audit.exported')
  assert.equal(events.filter(e=>e.event==='decision.approve').length,3)
  assert.equal(JSON.stringify(events).includes('需复查'),false)
})
