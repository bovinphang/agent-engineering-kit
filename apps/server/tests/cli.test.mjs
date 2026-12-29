import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Pool} from 'pg'
import {SignJWT,generateKeyPair} from 'jose'
import {oidc} from '../dist/auth.js'
import {buildApp} from '../dist/api.js'
import {migrate} from '../dist/store.js'
import {syncTeam,teamGate} from '../../../dist/packages/core/src/team.js'
import {query} from '../../../dist/packages/core/src/mcp.js'

const connectionString=process.env.AEK_TEST_DATABASE_URL
test('实际 CLI 与 MCP 经 HTTP、签名 JWT 和 PostgreSQL 检查候选绑定，GET 不产生写操作',{skip:!connectionString},async t=>{
  const root=await mkdtemp(join(tmpdir(),'aek-team-cli-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'pipe'})
  git('init','-q','-b','feature/sync')
  git('config','user.name','test')
  git('config','user.email','test@example.invalid')
  await mkdir(join(root,'docs/06-tasks/contracts'),{recursive:true})
  await writeFile(join(root,'docs/06-tasks/contracts/TASK-001.json'),'{}')
  await mkdir(join(root,'.ai-engineering'))
  const config=join(root,'.ai-engineering/config.json')
  await writeFile(config,'{"technologyProfiles":["typescript"]}')
  const state={id:'sample',stageStatus:{requirements:'passed',spec:'passed',design:'passed',plan:'passed',implement:'passed',verify:'passed',review:'passed',deliver:'active',learn:'pending'},reviews:[{id:'pass'}],artifactHashes:{requirements:'ok',spec:'ok'},evidence:[],currentStage:'deliver'}
  await writeFile(join(root,'.ai-engineering/state.json'),JSON.stringify(state))
  git('add','.')
  git('commit','-qm','test: 构造样例项目')
  const schema='aek_cli_'+randomUUID().replaceAll('-','')
  const admin=new Pool({connectionString})
  await admin.query('CREATE SCHEMA '+schema)
  const db=new Pool({connectionString,options:'-c search_path='+schema})
  t.after(async()=>{
    await db.end()
    await admin.query('DROP SCHEMA '+schema+' CASCADE')
    await admin.end()
  })
  await migrate(db)
  const {publicKey,privateKey}=await generateKeyPair('ES256')
  const token=id=>new SignJWT({sub:id,org:'org',kind:'human',github_login:id}).setProtectedHeader({alg:'ES256'})
    .setIssuer('test').setAudience('aek').setIssuedAt().setExpirationTime('10m').sign(privateKey)
  const repository='scope/project',workflow='.github/workflows/test.yml'
  let status='passed',writes=0
  const provider={verify:async()=>({status,attempt:1,url:'',reason:'test',authors:['dev'],branch:'feature/sync'}),publish:async()=>{writes++}}
  const app=buildApp({db,provider,bindings:[{org:'org',admin:'owner',repository,workflow}],
    authenticate:oidc('test','aek',async()=>publicKey)})
  const origin=await app.listen({host:'127.0.0.1',port:0})
  t.after(()=>app.close())
  const post=async(id,path,payload)=>{
    const res=await app.inject({url:'/api/projects'+path,method:'POST',headers:{authorization:'Bearer '+await token(id)},payload})
    assert.equal(res.statusCode,200,res.body)
    return res.json()
  }
  const p=await post('owner','',{name:'case',repository,workflow,risk:'standard',required:1,ttlHours:24,retentionDays:90,
    members:[{id:'owner',roles:['admin','approver']},{id:'dev',roles:['developer']}]})
  Object.assign(process.env,{AEK_TEAM_URL:origin,AEK_PROJECT_ID:p.id,AEK_TEAM_TOKEN:await token('dev')})
  const sync=()=>syncTeam(root,state,true,'1',1,0,['dev'])
  const candidate=await sync()
  assert.deepEqual(await sync(),candidate)
  assert.equal((await teamGate(root,state)).status,'approval')
  await post('owner','/'+p.id+'/runs/sample/decisions',{version:candidate.version,decision:'approve',requestId:'yes',reason:''})
  const snapshot=async()=> (await db.query(`SELECT
    (SELECT jsonb_agg(data) FROM aek_runs) as runs,
    (SELECT jsonb_agg(p) FROM aek_publications p) as queue,
    (SELECT count(*) FROM aek_audit) as events`)).rows[0]
  const before=await snapshot()
  assert.equal((await teamGate(root,state)).ok,true)
  assert.equal((await query(root,'project_status')).ok,true)
  status='failed'
  assert.equal((await teamGate(root,state)).ok,false)
  assert.equal((await query(root,'project_status')).ok,false)
  status='passed'
  await writeFile(config,'{"technologyProfiles":["android"]}')
  assert.equal((await teamGate(root,state)).status,'unknown')
  assert.equal((await query(root,'project_status')).ok,false)
  git('commit','-qam','test: 修改候选')
  assert.equal((await teamGate(root,state)).ok,false)
  assert.deepEqual(await snapshot(),before)
  assert.equal(writes,0)
})
