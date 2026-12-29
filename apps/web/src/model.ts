export const roleNames = { admin: '管理员', developer: '开发者', approver: '审批人', auditor: '审计员' }
export type Role = keyof typeof roleNames
export type Member = { id: string; roles: Role[] }
export type Session = {
  id: string
  org: string
  canCreate: boolean
  github?: string
  kind: 'human' | 'service'
}
export type Project = {
  id: string
  name: string
  repository: string
  workflow: string
  risk: 'basic' | 'standard' | 'regulated'
  required: number
  ttlHours: number
  retentionDays: number
  members: Member[]
  version: number
}
export type Config = Omit<Project, 'id' | 'version'>
export type Decision = {
  github: string
  actor: string
  decision: 'approve' | 'reject'
  reason: string
  at: string
}
export const gateLabels = {
  unknown: '无法核验',
  stale: '已过期',
  rejected: '已驳回',
  failed: '验证失败',
  pending: '等待验证',
  approval: '待审批',
  ready: '可交付',
  local: '本地条件未满足',
}
export type Status = keyof typeof gateLabels
export type Run = {
  id: string
  sequence: number
  version: number
  sha: string
  branch: string
  ciRunId: string
  requirements: string
  contract: string
  tree: string
  config: string
  profiles: string[]
  review: string
  reviewPassed: boolean
  localReady: boolean
  stages: Record<string, string>
  implementers: string[]
  actor: string
  updatedAt: string
  checkedAt: string
  policy: number
  participants: string[]
  superseded?: boolean
  ci: {
    status: 'unknown' | 'passed' | 'failed' | 'pending'
    attempt: number
    url: string
    reason: string
    authors?: string[]
  }
  decisions: Decision[]
  gate: { ok: boolean; status: Status; reasons: string[]; approved: number; required: number }
  previousSha?: string
}
export type Audit = {
  id: string
  actor: string
  at: string
  event: string
  runId: string | null
  snapshot: object
}

export const stages = {
  requirements: '需求分析',
  spec: '需求规格',
  design: '架构设计',
  plan: '任务规划',
  implement: '编码实施',
  verify: '自动验证',
  review: '独立审查',
  deliver: '交付验收',
  learn: '复盘沉淀',
}
export type Stage = keyof typeof stages
export const stageLabels: Record<string, string> = {
  pending: '未开始',
  active: '进行中',
  blocked: '已阻断',
  failed: '失败',
  passed: '已通过',
  approved: '已批准',
  stale: '已过期',
  skipped: '已跳过',
}
export function approvalBlock(run: Run, me: Session, roles: Role[], ttlHours: number, reject = false) {
  if (!roles.includes('approver')) return '当前账号没有审批人角色。'
  if (run.actor === me.id || run.implementers.includes(me.id) || run.participants.includes(me.id))
    return '提交者和实施人不能审批自己的候选。'
  if (me.kind !== 'human' || !me.github) return '须使用已关联 GitHub 账号的个人身份进行审批。'
  const github = me.github.toLowerCase()
  if (!run.ci.authors?.length || run.ci.authors.some((a) => a.toLowerCase() === github))
    return '提交作者不能审批，或当前无法核实作者身份。'
  if (!['approval', 'ready', 'local'].includes(run.gate.status))
    return '候选当前不允许审批，请先解决阻断项。'
  if (
    !reject &&
    run.decisions.some(
      (d) =>
        (d.actor === me.id || d.github.toLowerCase() === github) &&
        Date.now() - Date.parse(d.at) < ttlHours * 3600000,
    )
  )
    return '已记录你的决定。'
  return ''
}
export function gateStatus(run: Run, offline: boolean): Status {
  return offline || (run.gate.status === 'ready' && !run.gate.ok) ? 'unknown' : run.gate.status
}
export function dateText(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(+date) ? '—' : date.toLocaleString('zh-CN', { hour12: false })
}
