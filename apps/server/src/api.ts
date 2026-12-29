import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import {
  candidateSchema, decisionSchema, eligible, gate, HttpError, identifier, projectSchema, roles, updateSchema,
  type Binding, type Identity, type Project, type Provider, type Run,
} from './domain.js'
import { audit, find, hash, project, refresh, replay, runs, save, transact } from './store.js'

interface Options {
  db:Pool
  authenticate:(token:string)=>Promise<Identity>
  provider:Provider
  bindings:Binding[]
}
interface Context {c:PoolClient;p:Project;who:Identity;body:unknown;runId:string}
function requireRole({who,p}:Context,role:'admin'|'developer'|'auditor'|'approver') {
  if((who.kind!=='human' && role!=='developer') || !roles(p,who.id).includes(role))
    throw new HttpError(403,'当前身份无权执行该操作')
}
const view=(p:Project,r:Run)=>({...r,gate:gate(p,r)})
const conflict=()=>new HttpError(409,'版本或序号冲突，请刷新候选')

export function buildApp({db,authenticate,provider,bindings}:Options) {
  const app=Fastify({bodyLimit:128*1024})
  const identities=new WeakMap<object,Identity>()
  app.setErrorHandler((e:unknown,_req,reply)=>{
    if(e instanceof HttpError) return reply.code(e.status).send({error:e.message})
    if(e instanceof z.ZodError) return reply.code(400).send({error:'字段无效 '+e.issues[0]?.path.join('.')})
    const err=e as {code?:string;statusCode?:number}
    if(err.code==='23505') return reply.code(409).send({error:'标识或仓库已被使用'})
    if(err.statusCode===400 || err.statusCode===413) return reply.code(err.statusCode).send({error:'请求格式或大小不符合要求'})
    return reply.code(503).send({error:'暂时无法核验，请稍后重试'})
  })
  app.addHook('onRequest',async(req,reply)=>{
    reply.header('Cache-Control','private, no-store')
    const match=/^Bearer ([^\s]+)$/.exec(req.headers.authorization??'')
    if(!match) throw new HttpError(401,'需要登录')
    try { identities.set(req,await authenticate(match[1]!)) }
    catch { throw new HttpError(401,'令牌无效或已过期') }
  })
  const permitted=(who:Identity)=>bindings.filter(b=>who.kind==='human' && b.org===who.org && b.admin===who.id)
  app.get('/api/me',async req=>{
    const who=identities.get(req)!
    return {...who,canCreate:!!permitted(who).length}
  })
  app.get('/api/projects',async req=>{
    const who=identities.get(req)!
    const result=await db.query("SELECT data FROM aek_projects WHERE org=$1 AND data->'members' @> $2::jsonb ORDER BY data->>'name'",
      [who.org,JSON.stringify([{id:who.id}])])
    return result.rows.map(row=>row.data)
  })
  app.post('/api/projects',async req=>{
    const who=identities.get(req)!
    const data=projectSchema.parse(req.body)
    if(!permitted(who).some(b=>b.repository===data.repository && b.workflow===data.workflow))
      throw new HttpError(403,'该身份没有对应仓库和工作流的接入授权')
    const p={...data,id:randomUUID(),version:1}
    if(!roles(p,who.id).includes('admin')) throw new HttpError(400,'请将创建者设为管理员')
    return transact(db,async c=>{
      await c.query('INSERT INTO aek_projects(id,org,data) VALUES ($1,$2,$3)',[p.id,who.org,p])
      await audit(c,p,who.id,'project.created',p)
      return p
    })
  })
  function route(method:'GET'|'POST'|'PUT',suffix:string,handler:(ctx:Context)=>Promise<unknown>) {
    app.route({method,url:'/api/projects/:id'+suffix,async handler(req){
      const who=identities.get(req)!
      const {id,runId}=z.object({id:z.uuid(),runId:identifier.optional()}).parse(req.params)
      const result=await transact(db,async c=>{
        const p=await project(c,who,id)
        return handler({c,p,who,runId:runId??'',body:req.body})
      })
      // Preserve newly discovered CI changes even when a stale decision is refused.
      if(result instanceof HttpError) throw result
      return result
    }})
  }
  route('PUT','',async ctx=>{
    requireRole(ctx,'admin')
    const {p,c,body,who}=ctx
    const {version,reason,...data}=updateSchema.parse(body)
    if(version!==p.version) throw conflict()
    if(p.repository!==data.repository || p.workflow!==data.workflow)
      throw new HttpError(400,'绑定不可替换，请为新仓库创建独立项目')
    const next={...data,id:p.id,version:version+1}
    await c.query('UPDATE aek_projects SET data=$1 WHERE id=$2',[next,p.id])
    await audit(c,next,who.id,'project.updated',{reason,previous:p,current:next})
    for(const r of await runs(c,p)) {
      if(r.superseded) continue
      r.version++
      r.decisions=r.decisions.filter(d=>d.decision==='reject')
      await save(c,next,r)
    }
    return next
  })
  route('GET','/runs',async({p,c})=>(await runs(c,p)).map(r=>view(p,r)))
  route('GET','/runs/:runId',async({p,c,runId})=>view(p,await find(c,p,runId)))
  route('POST','/runs',async ctx=>{
    requireRole(ctx,'developer')
    const {c,p,body,who}=ctx
    const input=candidateSchema.parse(body)
    const digest=hash(input)
    if(await replay(c,p,who.id,input.eventId,digest)) return view(p,await find(c,p,input.id))
    const history=await runs(c,p)
    const old=history.find(r=>r.id===input.id)
    if(old?.superseded || (old?.version??0)!==input.version || (old?.sequence??0)+1!==input.sequence)
      throw conflict()
    if(old && old.branch!==input.branch) throw new HttpError(409,'同一运行不能变更分支')
    if(history.some(r=>r.sha===input.sha && r.id!==input.id))
      throw new HttpError(409,'该提交已关联其他运行')
    if((await c.query(`SELECT 1 FROM aek_audit WHERE project=$1 AND event='decision.reject'
      AND snapshot->>'sha'=$2 LIMIT 1`,[p.id,input.sha])).rowCount)
      throw new HttpError(409,'已驳回提交必须修订后再同步')
    const at=new Date().toISOString()
    const previous=old??history.find(r=>r.branch===input.branch && !r.superseded)
    const r:Run={...input,actor:who.id,participants:[...new Set([...(old?.participants??[]),who.id,...input.implementers])],
      version:input.version+1,updatedAt:at,checkedAt:at,policy:p.version,previousSha:previous?.sha,
      ci:{status:'unknown',attempt:0,reason:'尚未核验',url:''},decisions:[]}
    if(previous && previous.sha!==r.sha) {
      previous.superseded=true
      previous.version++
      await save(c,p,previous)
      await audit(c,p,who.id,'candidate.superseded',previous,previous.id)
    }
    await refresh(c,p,r,provider)
    await audit(c,p,who.id,'candidate.synced',r,r.id,input.eventId,digest)
    return view(p,r)
  })
  route('GET','/runs/:runId/gate',async({c,p,runId})=>{
    const r=await find(c,p,runId)
    // Real-time MCP and CLI reads must never enqueue a publication or mutate a decision.
    await refresh(c,p,r,provider,false)
    const {sha,branch,config,review,contract,tree,requirements,version}=r
    return {...gate(p,r),sha,branch,config,review,contract,tree,requirements,version}
  })
  route('POST','/runs/:runId/refresh',async({c,p,runId})=>{
    const r=await find(c,p,runId)
    await refresh(c,p,r,provider)
    return view(p,r)
  })
  route('POST','/runs/:runId/decisions',async ctx=>{
    requireRole(ctx,'approver')
    const {c,p,who,runId,body}=ctx
    const input=decisionSchema.parse(body)
    const digest=hash({runId,...input})
    const r=await find(c,p,runId)
    if(await replay(c,p,who.id,input.requestId,digest)) {
      const row=(await c.query('SELECT snapshot FROM aek_audit WHERE project=$1 AND actor=$2 AND request_id=$3',
        [p.id,who.id,input.requestId])).rows[0]
      return {...view(p,r),replayedDecision:(row.snapshot as Run).decisions.at(-1)}
    }
    if(r.version!==input.version || r.policy!==p.version || r.superseded) throw conflict()
    await refresh(c,p,r,provider)
    if(r.version!==input.version) return conflict()
    if(!who.github || !eligible(p,r,who.id,who.github)) return new HttpError(403,'缺少独立审批资格或可信 GitHub 身份')
    if(!['approval','local','ready'].includes(gate(p,r).status)) return new HttpError(409,'当前候选尚不能审批')
    const at=new Date().toISOString()
    const decision={...input,actor:who.id,github:who.github,at}
    if(input.decision==='approve' && r.decisions.some(d=>
      (d.actor===who.id || d.github.toLowerCase()===who.github!.toLowerCase()) &&
      Date.now()-Date.parse(d.at)<p.ttlHours*3600000)) return new HttpError(409,'同一身份不能重复批准')
    r.decisions.push(decision)
    r.version++
    r.updatedAt=at
    await save(c,p,r)
    await audit(c,p,who.id,'decision.'+input.decision,view(p,r),r.id,input.requestId,digest)
    return view(p,r)
  })
  async function history(ctx:Context,exp:boolean) {
    const {c,p,who}=ctx
    if(exp) {
      requireRole(ctx,'auditor')
      await audit(c,p,who.id,'audit.exported',{retentionDays:p.retentionDays})
    }
    const result=await c.query(`SELECT id,actor,event,at,run_id AS "runId",snapshot FROM aek_audit
      WHERE project=$1 AND at>=now()-$2*interval '1 day' ORDER BY id DESC`,[p.id,p.retentionDays])
    return exp?result.rows.map(row=>({...row,snapshot:redact(row.snapshot)})):result.rows
  }
  route('GET','/audit',ctx=>history(ctx,false))
  route('POST','/audit/export',ctx=>history(ctx,true))
  return app
}

function redact(value:unknown):unknown {
  if(Array.isArray(value)) return value.map(redact)
  if(value && typeof value==='object') return Object.fromEntries(Object.entries(value)
    .filter(([k])=>!['members','reason','url','github','participants','implementers','authors'].includes(k))
    .map(([k,v])=>[k,redact(v)]))
  return value
}
