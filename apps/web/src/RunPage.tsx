import { useState } from 'react'
import { ArrowRight, GitBranch, RefreshCw } from 'lucide-react'
import { gateStatus, approvalBlock, dateText, type Run, type Decision, type Stage } from './model'
import { Badge, Commit, Dialog, Empty, Notice } from './ui'
import { steps, Timeline, StageInfo, Changes, Evidence } from './Evidence'
import type { Panel, ActionProps } from './App'
import { HttpError, errorText } from './api'

type Props = Panel &
  ActionProps & {
    mode: 'run' | 'approval'
    rid: string
    select: (id: string) => void
    navigate: (tab: 'run' | 'approval' | 'audit', r?: Run) => void
    notify: (text: string) => void
  }
type Target = {
  run: Run
  policy: number
  choice: Decision['decision']
  reason: string
  requestId: string
}
const advice = {
  unknown: '重新核验 CI 来源与执行结果。',
  failed: '修复未通过的检查后重新验证。',
  stale: '同步当前提交及最新策略。',
  pending: '等待工作流完成，再刷新验证结果。',
  rejected: '查看驳回意见，修订后提交新候选。',
  approval: '请符合资格的审批人核对本次候选。',
  local: '请开发者补齐本地验收材料并同步。',
  ready: '交付时需要再次核验当前提交、权限和策略。',
}
export function RunPage(props: Props) {
  const {
    project,
    runs,
    mode,
    rid,
    roles,
    me,
    offline,
    select,
    navigate,
    api,
    failed,
    refresh,
    notify,
  } = props
  const approval = mode === 'approval'
  const [chosen, setChosen] = useState<Stage>()
  const [target, setTarget] = useState<Target>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const run =
    runs.find((r) => r.id === rid) ??
    (approval ? runs.find((r) => r.gate.status === 'approval') : undefined) ??
    runs[0]
  if (!run) return <Empty title="尚无运行记录">同步首个候选后即可查看详情。</Empty>
  const status = gateStatus(run, offline)
  const stage =
    chosen ??
    steps.find((k) => ['active', 'blocked', 'failed', 'stale'].includes(run.stages[k])) ??
    'verify'
  const deny = (reject: boolean) =>
    offline ? '当前为只读快照，请恢复连接。' : approvalBlock(run, me, roles, project.ttlHours, reject)
  const changed =
    target &&
    (target.run.id !== run.id ||
      target.run.version !== run.version ||
      target.run.sha !== run.sha ||
      target.policy !== project.version)
  function open(choice: Decision['decision']) {
    setError('')
    select(run.id)
    setTarget({ run, policy: project.version, choice, reason: '', requestId: crypto.randomUUID() })
  }
  async function submit() {
    if (!target || changed || stale || busy || deny(target.choice === 'reject')) return
    setBusy(true)
    setError('')
    try {
      await api.decide(project.id, run.id, {
        decision: target.choice,
        reason: target.reason.trim(),
        version: target.run.version,
        requestId: target.requestId,
      })
      setTarget(undefined)
      notify(target.choice === 'approve' ? '批准已记录。' : '驳回意见已记录。')
      await refresh()
    } catch (e) {
      setError(errorText(e))
      if (e instanceof HttpError && e.status === 409) {
        setStale(true)
        await refresh()
      }
      if (!(e instanceof HttpError) || e.status === 401 || e.status === 403) failed(e)
    } finally {
      setBusy(false)
    }
  }
  async function verify() {
    setBusy(true)
    setError('')
    try {
      await api.refresh(project.id, run.id)
      await refresh()
      setStale(false)
      notify('已重新核验 CI。')
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
    }
  }
  const remaining = Math.max(0, run.gate.required - run.gate.approved)
  const approvers = project.members.filter(
    (m) =>
      m.roles.includes('approver') &&
      m.id !== run.actor &&
      !run.implementers.includes(m.id) &&
      !run.participants.includes(m.id),
  )
  return (
    <>
      <div className="run-bar surface">
        <label>
          运行
          <select
            aria-label="选择运行"
            value={run.id}
            disabled={busy}
            onChange={(e) => {
              select(e.target.value)
              setChosen(undefined)
              setStale(false)
              notify('')
            }}
          >
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} · {r.sha.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        <span className="row">
          <GitBranch size={16} />
          {run.branch}
        </span>
        <Commit sha={run.sha} />
        <span>同步序号 {run.sequence} · 版本 {run.version}</span>
        <Badge status={status} />
        <button className="secondary" onClick={verify} disabled={offline || busy || !!run.superseded}>
          <RefreshCw size={15} />
          核验 CI
        </button>
      </div>
      <div className={'run-layout ' + (approval ? 'wide' : '')}>
        {!approval && <Timeline run={run} stage={stage} select={setChosen} />}
        <div className="center stack">
          {approval ? (
            <Changes run={run} repository={project.repository} />
          ) : (
            <StageInfo run={run} stage={stage} />
          )}
          <Evidence run={run} audit={() => navigate('audit', run)} />
        </div>
        <div className="gate stack">
          <section className="surface pad">
            <h2>交付判定</h2>
            <p>{advice[status]}</p>
            {run.gate.reasons.length > 0 && (
              <ul>
                {run.gate.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
            <div className="row between">
              <strong>有效审批</strong>
              <b>
                {run.gate.approved} / {run.gate.required}
              </b>
            </div>
            <progress value={run.gate.approved} max={run.gate.required} />
            <small>
              {remaining ? '还需 ' + remaining + ' 人批准' : '人数已满足'} · 策略 v{project.version}
            </small>
            <p className="small">
              审批角色（排除已知参与者）
              <br />
              {approvers.map((m) => m.id).join('、') || '无'}。服务端还会核对 GitHub 作者身份。
            </p>
            {!approval && (
              <button className="primary full" onClick={() => navigate('approval', run)}>
                前往审批中心
                <ArrowRight size={16} />
              </button>
            )}
          </section>
          {approval && (
            <section className="surface pad actions">
              <h2>人工决策</h2>
              {run.decisions.map((d) => (
                <p key={d.actor + d.at}>
                  <strong>
                    {d.actor} · {d.decision === 'approve' ? '批准' : '驳回'}
                  </strong>
                  <small>{dateText(d.at)}</small>
                  {d.reason}
                </p>
              ))}
              {deny(false) && <p>{deny(false)}</p>}
              {stale && <Notice>候选已变化，请重新核验 CI 后再决策。</Notice>}
              <div className="row">
                <button
                  className="secondary danger"
                  disabled={!!deny(true) || busy || stale}
                  onClick={() => open('reject')}
                >
                  驳回
                </button>
                <button
                  className="primary"
                  disabled={!!deny(false) || busy || stale}
                  onClick={() => open('approve')}
                >
                  批准
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
      {target && (
        <Dialog
          title={target.choice === 'reject' ? '确认驳回候选' : '确认批准候选'}
          busy={busy}
          close={() => setTarget(undefined)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <p>
              {project.repository} · {target.run.id} · 版本 {target.run.version}
            </p>
            <Commit sha={target.run.sha} full />
            <label>
              {target.choice === 'reject' ? '驳回理由（必填）' : '审批意见（选填）'}
              <input
                maxLength={500}
                disabled={busy}
                value={target.reason}
                required={target.choice === 'reject'}
                onChange={(e) =>
                  setTarget({ ...target, reason: e.target.value, requestId: crypto.randomUUID() })
                }
              />
            </label>
            {(changed || stale || error || offline) && (
              <Notice>
                {changed
                  ? '候选已变化，请关闭弹窗后重新核对。'
                  : error || '暂时无法提交，请核对最新状态。'}
              </Notice>
            )}
            <div className="row end">
              <button
                autoFocus
                type="button"
                disabled={busy}
                className="secondary"
                onClick={() => setTarget(undefined)}
              >
                取消
              </button>
              <button
                type="submit"
                className={target.choice === 'reject' ? 'primary reject' : 'primary'}
                disabled={
                  busy ||
                  !!changed ||
                  stale ||
                  !!deny(target.choice === 'reject') ||
                  (target.choice === 'reject' && !target.reason.trim())
                }
              >
                {target.choice === 'reject' ? '确认驳回' : '确认批准'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
