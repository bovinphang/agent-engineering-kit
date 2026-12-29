import { z } from 'zod'
import type { verifyGithub, publishGithub } from './github.js'

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
export const identifier = z.string().min(1).max(128).regex(/^[\w.:@|+-]+$/)
export const githubName = z.string().regex(/^[\w-]{1,100}$/)
export const identity = z.object({
  id: identifier, org: identifier, kind: z.enum(['human','service']), github: githubName.optional()
})
export type Identity = z.infer<typeof identity>
export const binding = z.strictObject({
  org: identifier, admin: identifier,
  repository: z.string().regex(/^[\w-]+\/[\w.-]+$/).max(200).refine(v => !['.','..'].includes(v.split('/')[1]!)),
  workflow: z.string().regex(/^\.github\/workflows\/[\w.-]+\.ya?ml$/).max(200)
})
export type Binding = z.infer<typeof binding>
const role = z.enum(['admin','developer','approver','auditor'])
const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\x00-\x1f\x7f]+$/)
export const projectSchema = z.strictObject({
  name: text(100), repository: binding.shape.repository, workflow: binding.shape.workflow,
  risk: z.enum(['basic','standard','regulated']),
  required: z.int().min(1).max(20), ttlHours: z.int().min(1).max(8760),
  retentionDays: z.int().min(1).max(3650),
  members: z.array(z.strictObject({id:identifier, roles:z.array(role).min(1).max(4)})).min(1).max(500)
}).refine(p => new Set(p.members.map(m=>m.id)).size === p.members.length, '成员身份重复')
  .refine(p => p.members.some(m=>m.roles.includes('admin')), '必须保留管理员')
  .refine(p => p.members.filter(m=>m.roles.includes('approver')).length >= p.required, '审批人数超过审批成员数量')
  .refine(p => p.risk !== 'regulated' || p.required >= 2, '受监管项目至少需要两位审批人')
export type Project = z.infer<typeof projectSchema> & { id:string;version:number }
export const updateSchema = projectSchema.safeExtend({version:z.int().positive(),reason:text(500)})
const hash = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
export const candidateSchema = z.strictObject({
  id: identifier, eventId: identifier, sequence:z.int().positive(), version:z.int().nonnegative(),
  sha:z.string().regex(/^[a-f0-9]{40}$/), branch:text(255), ciRunId:z.string().regex(/^[1-9]\d{0,18}$/),
  requirements:hash,contract:hash,tree:hash,config:hash,
  profiles:z.array(identifier).max(100),review:hash,reviewPassed:z.boolean(),localReady:z.boolean(),
  stages:z.record(z.enum(['requirements','spec','design','plan','implement','verify','review','deliver','learn']),
    z.enum(['pending','active','passed','stale'])),implementers:z.array(identifier).min(1).max(100)
}).refine(r=>!r.localReady || (r.reviewPassed && r.stages.deliver==='active' && r.stages.learn==='pending'),'交付阶段不一致')
  .refine(r=>!r.reviewPassed || [r.stages.requirements,r.stages.spec,r.stages.design,r.stages.plan,
    r.stages.implement,r.stages.verify,r.stages.review].every(status=>status==='passed'),'审查前置条件不完整')
export const decisionSchema = z.strictObject({
  requestId:identifier, version:z.int().positive(),decision:z.enum(['approve','reject']),
  reason:z.string().trim().max(500).regex(/^[^\x00-\x1f\x7f]*$/)
}).refine(v => v.decision !== 'reject' || !!v.reason, '驳回必须说明原因')
export type Decision = z.infer<typeof decisionSchema> & {actor:string;github:string;at:string}
export type Ci = Awaited<ReturnType<typeof verifyGithub>>
export interface Provider {verify:typeof verifyGithub;publish:typeof publishGithub}
export type Run = z.infer<typeof candidateSchema> & {
  actor:string;updatedAt:string;ci:Ci;policy:number;checkedAt:string;previousSha?:string
  decisions: Decision[];superseded?:boolean;participants:string[];verificationPolicy?:string
}
export function roles(p:Project,id:string) { return p.members.find(m=>m.id===id)?.roles ?? [] }
export function eligible(p:Project,r:Run,id:string,github:string) {
  return roles(p,id).includes('approver') && id!==r.actor && !r.implementers.includes(id)
    && !r.participants?.includes(id) && !!github && !!r.ci.authors?.length
    && !r.ci.authors.some(a=>a.toLowerCase()===github.toLowerCase())
}
export function gate(p:Project,r:Run,now=Date.now()) {
  const voters = new Set<string>(), accounts = new Set<string>()
  for(const d of r.decisions) {
    if(d.decision!=='approve' || !eligible(p,r,d.actor,d.github)) continue
    const age = now - Date.parse(d.at)
    if(!(age>=0 && age<p.ttlHours*3600000) || accounts.has(d.github.toLowerCase()) || voters.has(d.actor)) continue
    voters.add(d.actor)
    accounts.add(d.github.toLowerCase())
  }
  const blockers: [string,string][]=[]
  if(r.ci.status==='unknown' || !(now-Date.parse(r.checkedAt)<120000)) blockers.push(['unknown','无法核验最新 CI 结果，请刷新'])
  if(r.superseded || r.policy!==p.version) blockers.push(['stale','候选或策略已过期，请重新同步'])
  if(r.decisions.some(d=>d.decision==='reject')) blockers.push(['rejected','候选已驳回，请提交修订'])
  if(r.ci.status==='failed') blockers.push(['failed','CI 未通过'])
  if(!r.reviewPassed) blockers.push(['failed','独立审查未通过'])
  if(r.ci.status==='pending') blockers.push(['pending','等待 CI'])
  if(voters.size<p.required) blockers.push(['approval','独立审批人数不足'])
  if(!r.localReady) blockers.push(['local','本地交付条件未满足'])
  return {ok:!blockers.length,status:blockers[0]?.[0]??'ready',reasons:blockers.map(([,reason])=>reason),
    approved:voters.size,required:p.required}
}
