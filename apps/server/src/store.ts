import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Pool, PoolClient } from 'pg'
import { gate, HttpError, roles, type Ci, type Identity, type Project, type Provider, type Run } from './domain.js'

export async function migrate(db:Pool) {
  await db.query(await readFile(new URL('../migrations/001-platform.sql',import.meta.url),'utf8'))
}

export async function transact<T>(db:Pool,fn:(c:PoolClient)=>Promise<T>):Promise<T> {
  const c=await db.connect()
  try {
    await c.query('BEGIN')
    const result=await fn(c)
    await c.query('COMMIT')
    return result
  } catch(e) {
    await c.query('ROLLBACK')
    throw e
  } finally { c.release() }
}

export function hash(value:unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export async function project(c:PoolClient,who:Identity,id:string) {
  const p=(await c.query('SELECT data FROM aek_projects WHERE id=$1 AND org=$2 FOR UPDATE',[id,who.org])).rows[0]?.data as Project|undefined
  if(!p || !roles(p,who.id).length) throw new HttpError(404,'项目不存在或无权限')
  return p
}

export async function runs(c:PoolClient,p:Project) {
  const {rows}=await c.query("SELECT data FROM aek_runs WHERE project=$1 ORDER BY data->>'updatedAt' DESC",[p.id])
  return rows.map(row=>row.data as Run)
}

export async function find(c:PoolClient,p:Project,id:string) {
  const row=(await c.query('SELECT data FROM aek_runs WHERE project=$1 AND id=$2',[p.id,id])).rows[0]
  if(!row) throw new HttpError(404,'运行不存在')
  return row.data as Run
}

export async function audit(c:PoolClient,p:Project,actor:string,event:string,snapshot:object,runId?:string,requestId?:string,digest?:string) {
  await c.query('INSERT INTO aek_audit (project,actor,event,snapshot,run_id,request_id,digest) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [p.id,actor,event,snapshot,runId,requestId,digest])
}

export async function replay(c:PoolClient,p:Project,actor:string,key:string,digest:string) {
  const row=(await c.query('SELECT digest FROM aek_audit WHERE project=$1 AND actor=$2 AND request_id=$3',[p.id,actor,key])).rows[0]
  if(!row) return false
  if(row.digest!==digest) throw new HttpError(409,'请求标识已用于其他操作')
  return true
}

export async function save(c:PoolClient,p:Project,r:Run) {
  await c.query(`INSERT INTO aek_runs (project,id,data) VALUES ($1,$2,$3)
    ON CONFLICT(project,id) DO UPDATE SET data=excluded.data, checked_at=now()`,[p.id,r.id,r])
  await c.query(`INSERT INTO aek_publications (project,sha,run_id,expected) VALUES ($1,$2,$3,$4)
    ON CONFLICT(project,sha) DO UPDATE SET expected=excluded.expected, run_id=excluded.run_id,
    retry_at=CASE WHEN aek_publications.expected!=excluded.expected THEN now() ELSE aek_publications.retry_at END`,
    [p.id,r.sha,r.id,gate(p,r).ok])
}

export async function refresh(c:PoolClient,p:Project,r:Run,provider:Provider,persist=true) {
  if(r.superseded || r.policy!==p.version) return
  let ci:Ci
  try {
    ci=await provider.verify({repository:p.repository,workflow:p.workflow,runId:r.ciRunId,sha:r.sha})
  } catch { ci={status:'unknown',attempt:0,url:'',reason:'未连接 CI'} }
  if(ci.attempt<r.ci.attempt || (ci.status==='passed' && (!ci.authors?.length || ci.branch!==r.branch))) {
    ci={status:'unknown',attempt:r.ci.attempt,url:'',reason:'验证来源或尝试版本不一致'}
  }
  const verificationPolicy=hash([process.env.AEK_WORKFLOW_SHA256,process.env.AEK_REQUIRED_JOBS])
  const changed=r.verificationPolicy!==verificationPolicy || ci.status!==r.ci.status || ci.attempt!==r.ci.attempt ||
    JSON.stringify(ci.authors)!==JSON.stringify(r.ci.authors)
  r.checkedAt=new Date().toISOString()
  if(changed) {
    // A retry or service disruption never revives an earlier approval.
    r.decisions=r.decisions.filter(d=>d.decision==='reject')
    if(persist) r.version++
    r.updatedAt=r.checkedAt
  }
  r.verificationPolicy=verificationPolicy
  r.ci=ci
  if(!persist) return
  if(changed) await audit(c,p,'system','ci.changed',r,r.id)
  await save(c,p,r)
}

// External writes consume only committed state. Serialize them with approvals on the project row.
export async function reconcile(db:Pool,provider:Provider) {
  const stale=await db.query(`SELECT project,id FROM aek_runs WHERE checked_at<now()-interval '60 seconds'
    AND data->>'superseded' IS DISTINCT FROM 'true' ORDER BY checked_at LIMIT 10`)
  for(const {project:id,id:runId} of stale.rows) {
    await transact(db,async c=>{
      const p=(await c.query('SELECT data FROM aek_projects WHERE id=$1 FOR UPDATE',[id])).rows[0]?.data as Project|undefined
      if(!p) return
      const r=await find(c,p,runId)
      if(!r.superseded && r.policy===p.version) await refresh(c,p,r,provider)
      else await c.query('UPDATE aek_runs SET checked_at=now() WHERE project=$1 AND id=$2',[id,runId])
    })
  }
  const pending=await db.query(`SELECT project,sha FROM aek_publications WHERE sent IS DISTINCT FROM expected
    AND retry_at<=now() ORDER BY retry_at LIMIT 25`)
  for(const {project:id,sha} of pending.rows) {
    await transact(db,async c=>{
      const p=(await c.query('SELECT data FROM aek_projects WHERE id=$1 FOR UPDATE',[id])).rows[0]?.data as Project|undefined
      if(!p) return
      const item=(await c.query('SELECT * FROM aek_publications WHERE project=$1 AND sha=$2',[id,sha])).rows[0]
      if(!item || item.sent===item.expected) return
      const r=await find(c,p,item.run_id)
      if(item.expected && r.sha===sha) await refresh(c,p,r,provider)
      const ok=item.expected && r.sha===sha && gate(p,r).ok
      try {
        await provider.publish({repository:p.repository,sha,status:ok?'passed':'blocked',reason:ok?'已通过':'未通过'})
      } catch {
        await c.query("UPDATE aek_publications SET sent=NULL,retry_at=now()+interval '60 seconds' WHERE project=$1 AND sha=$2",[id,sha])
        await audit(c,p,'system','publication.failed',{sha,ok},r.id)
        return
      }
      await c.query('UPDATE aek_publications SET sent=$3 WHERE project=$1 AND sha=$2',[id,sha,ok])
      await audit(c,p,'system','publication.sent',{sha,ok},r.id)
    })
  }
}
