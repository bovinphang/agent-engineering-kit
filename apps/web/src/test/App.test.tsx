import { expect, test, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../App'
import { approvalBlock, type Project, type Run, type Session } from '../model'

const me: Session = { id: 'alice', org: 'team', github: 'alice', kind: 'human', canCreate: true }
const project: Project = {
  id: 'p1',
  name: '开发工具',
  repository: 'team/project',
  workflow: '.github/workflows/build.yml',
  version: 1,
  required: 1,
  risk: 'standard',
  ttlHours: 12,
  retentionDays: 90,
  members: [
    { id: 'alice', roles: ['admin', 'approver'] },
    { id: 'bob', roles: ['developer'] },
  ],
}
const now = new Date().toISOString()
const run: Run = {
  id: 'task-1',
  actor: 'bob',
  sha: 'a'.repeat(40),
  sequence: 1,
  version: 9,
  branch: 'main',
  policy: 1,
  checkedAt: now,
  updatedAt: now,
  requirements: 'a',
  contract: 'b',
  tree: 'c',
  config: 'd',
  review: '独立验证',
  reviewPassed: true,
  localReady: true,
  profiles: ['typescript'],
  ciRunId: '123',
  ci: { attempt: 1, reason: '通过', url: 'javascript:alert(1)', status: 'passed', authors: ['bob'] },
  decisions: [],
  implementers: ['bob'],
  participants: ['bob'],
  stages: { deliver: 'active' },
  gate: { ok: false, status: 'approval', reasons: ['独立审批人数不足'], approved: 0, required: 1 },
}
const user = userEvent.setup()
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => user.click(button(name))
async function init(opts: { conflict?: boolean; empty?: boolean; denied?: boolean } = {}) {
  const requests: { path: string; body: unknown }[] = []
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    expect(init.headers).toMatchObject({ Authorization: 'Bearer test' })
    const body = init.body ? JSON.parse(String(init.body)) : null
    requests.push({ path, body })
    if (path === '/api/me') return Response.json(me)
    if (path === '/api/projects' && init.method === 'GET')
      return Response.json(opts.empty ? [] : [project])
    if (path === '/api/projects/p1/runs')
      return opts.denied ? Response.json({}, { status: 403 }) : Response.json([run])
    if (path.endsWith('/decisions'))
      return opts.conflict ? Response.json({}, { status: 409 }) : Response.json(run)
    if (path === '/api/projects/p1/audit')
      return Response.json([
        {
          id: '1',
          at: now,
          event: 'candidate.synced',
          actor: 'bob',
          runId: run.id,
          snapshot: { version: 9 },
        },
      ])
    return Response.json(project)
  })
  vi.stubGlobal('fetch', fetcher)
  render(<App />)
  await user.type(screen.getByPlaceholderText('输入组织签发的访问令牌'), 'test')
  await click('进入工作台')
  if (!opts.empty && !opts.denied) await screen.findByText(run.id)
  return requests
}

test('筛选、九阶段证据、审计快照与导出权限', async () => {
  await init()
  const input = screen.getByRole('searchbox')
  await user.type(input, 'missing')
  expect(screen.queryByText(run.id)).toBeNull()
  await click('清除筛选')
  await user.click(screen.getByText(run.id))
  expect(screen.getAllByRole('button', { name: /^P\d/ })).toHaveLength(9)
  expect(screen.queryByRole('link', { name: '查看 CI 记录' })).toBeNull()
  await click('审计与重试记录')
  await user.click(await screen.findByText('同步候选', { selector: 'summary strong' }))
  expect(screen.getByText(/"version": 9/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /导出全部/ })).toBeNull()
})
test('离线禁用决策，在线驳回校验理由和候选版本', async () => {
  const requests = await init()
  await click('审批中心')
  expect(screen.getByText('同步序号 1 · 版本 9')).toBeInTheDocument()
  fireEvent(window, new Event('offline'))
  expect(button('批准')).toBeDisabled()
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(button('驳回')).toBeEnabled())
  await click('驳回')
  expect(button('确认驳回')).toBeDisabled()
  await user.type(screen.getByLabelText('驳回理由（必填）'), '请补充证据')
  await click('确认驳回')
  await screen.findByText('驳回意见已记录。')
  expect(requests.filter((r) => r.path.endsWith('decisions'))).toEqual([
    {
      path: '/api/projects/p1/runs/task-1/decisions',
      body: { requestId: expect.any(String), reason: '请补充证据', version: 9, decision: 'reject' },
    },
  ])
})
test('取消未产生审批，冲突后不重放旧决定', async () => {
  const requests = await init({ conflict: true })
  await click('审批中心')
  expect(screen.getByText('同步序号 1 · 版本 9')).toBeInTheDocument()
  await click('批准')
  await click('取消')
  await click('批准')
  await click('确认批准')
  await waitFor(() => expect(button('确认批准')).toBeDisabled())
  expect(requests.filter((r) => r.path.endsWith('decisions'))).toHaveLength(1)
})
test('修改策略必须填写原因和二次确认', async () => {
  const requests = await init()
  await click('项目设置')
  const field = screen.getByLabelText('项目名称')
  await user.type(field, '新版')
  expect(button('预览变更')).toBeDisabled()
  await user.type(screen.getByLabelText('变更原因'), '名称更新')
  await click('预览变更')
  expect(screen.getByText(/候选需重新同步/)).toBeVisible()
  await click('确认保存')
  await screen.findByText('项目设置已保存。')
  expect(requests.find((r) => r.path === '/api/projects/p1')?.body).toMatchObject({
    name: '开发工具新版',
    version: 1,
    reason: '名称更新',
  })
})
test('空项目接入入口与成员重复校验', async () => {
  await init({ empty: true })
  await user.click(await screen.findByRole('button', { name: '接入首个项目' }))
  await user.type(screen.getByLabelText('项目名称'), '接入')
  await user.type(screen.getByLabelText('GitHub 仓库'), 'team/app')
  await user.type(screen.getByLabelText('成员 2'), 'alice')
  await click('预览变更')
  expect(screen.getByText(/同一成员请合并角色/)).toBeVisible()
})
test('无权限不展示项目名称', async () => {
  await init({ denied: true })
  await screen.findByText(/无访问权限/)
  expect(screen.queryByText(project.name)).toBeNull()
})
test('身份去重、审批到期、禁止自批', () => {
  const voted: Run = {
    ...run,
    decisions: [{ actor: me.id, github: 'alice', decision: 'approve', at: now, reason: '' }],
  }
  expect(approvalBlock(voted, me, ['approver'], 12)).toMatch(/已记录/)
  expect(approvalBlock(voted, me, ['approver'], 12, true)).toBe('')
  voted.decisions[0].at = new Date(Date.now() - 13 * 3600000).toISOString()
  expect(approvalBlock(voted, me, ['approver'], 12)).toBe('')
  expect(approvalBlock(run, { ...me, github: 'Bob' }, ['approver'], 12)).toMatch(/作者/)
  expect(approvalBlock(run, { ...me, id: 'bob' }, ['approver'], 12)).toMatch(/自己/)
  expect(approvalBlock(run, me, ['admin'], 12)).toMatch(/审批人角色/)
})
