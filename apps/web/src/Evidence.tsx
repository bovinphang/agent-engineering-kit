import {
  ArrowUpRight,
  CheckCircle2,
  Circle,
  CircleAlert,
  Clock3,
  GitCompareArrows,
  ListChecks,
  Monitor,
  ShieldCheck,
} from 'lucide-react'
import { dateText, stages, stageLabels, type Run, type Stage } from './model'

const ciStates = { pending: '等待结果', unknown: '无法核验', failed: '验证失败', passed: '已通过' }
export const steps = Object.keys(stages) as Stage[]
export function Timeline({
  run,
  stage,
  select,
}: {
  run: Run
  stage: Stage
  select: (s: Stage) => void
}) {
  return (
    <section className="surface timeline">
      <h2>九阶段流程</h2>
      {steps.map((key, i) => {
        const status = run.stages[key] || 'pending'
        const Icon = ['passed', 'approved'].includes(status)
          ? CheckCircle2
          : ['failed', 'blocked', 'stale'].includes(status)
            ? CircleAlert
            : status === 'active'
              ? Clock3
              : Circle
        return (
          <button key={key} aria-pressed={stage === key} onClick={() => select(key)}>
            <Icon className={status} size={18} />
            <span>
              <small>P{i + 1}</small> {stages[key]}
            </span>
            <span className="sr-only">{stageLabels[status] || status}</span>
          </button>
        )
      })}
    </section>
  )
}
export function StageInfo({ run, stage }: { run: Run; stage: Stage }) {
  const rows: Record<Stage, [string, string][]> = {
    requirements: [['需求摘要', run.requirements]],
    spec: [['需求摘要', run.requirements]],
    design: [
      ['配置摘要', run.config],
      ['技术栈', run.profiles.join('、')],
    ],
    plan: [['契约摘要', run.contract]],
    implement: [
      ['实施人员', run.implementers.join('、')],
      ['源树摘要', run.tree],
    ],
    verify: [
      ['CI 运行', run.ciRunId],
      ['验证时间', dateText(run.checkedAt)],
    ],
    review: [
      ['审查引用', run.review],
      ['审查结果', run.reviewPassed ? '通过' : '未通过'],
    ],
    deliver: [
      ['策略版本', 'v' + run.policy],
      ['本地条件', run.localReady ? '已满足' : '未满足'],
    ],
    learn: [['运行标识', run.id]],
  }
  const status = run.stages[stage] || 'pending'
  return (
    <section className="surface pad">
      <div className="row between">
        <h2>{stages[stage]}</h2>
        <strong className={status}>{stageLabels[status] || status}</strong>
      </div>
      <dl>
        {rows[stage].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || '暂无记录'}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
export function Evidence({ run, audit }: { run: Run; audit: () => void }) {
  const url = /^https:\/\/github\.com\//.test(run.ci.url) ? run.ci.url : null
  return (
    <section className="surface pad">
      <h2>
        <ListChecks />
        验证证据
      </h2>
      <div className="evidence">
        <div>
          <h3>
            <Monitor size={16} />
            本地条件
          </h3>
          <b className={run.localReady ? 'passed' : 'failed'}>{run.localReady ? '已满足' : '未满足'}</b>
          <small>提交者 {run.actor}</small>
        </div>
        <div>
          <h3>
            <ShieldCheck size={16} />
            受信 CI
          </h3>
          <b className={run.ci.status}>{ciStates[run.ci.status]}</b>
          <small>
            第 {run.ci.attempt || '—'} 次执行 · {dateText(run.checkedAt)}
          </small>
        </div>
      </div>
      {run.ci.reason && <p>{run.ci.reason}</p>}
      <dl>
        <div>
          <dt>独立审查</dt>
          <dd>
            {run.reviewPassed ? '通过' : '未通过'} · {run.review}
          </dd>
        </div>
        <div>
          <dt>技术栈</dt>
          <dd>{run.profiles.join('、') || '未启用'}</dd>
        </div>
      </dl>
      <p className="small">平台仅展示摘要。日志完整性与截断情况请在验证来源核对。</p>
      <div className="row wrap">
        {url && (
          <a href={url} rel="noreferrer" target="_blank">
            查看 CI 记录
            <ArrowUpRight size={15} />
          </a>
        )}
        <button className="link" onClick={audit}>
          审计与重试记录
        </button>
      </div>
    </section>
  )
}
export function Changes({ run, repository }: { run: Run; repository: string }) {
  return (
    <section className="surface pad">
      <h2>
        <GitCompareArrows />
        候选差异
      </h2>
      <dl>
        <div>
          <dt>上次提交</dt>
          <dd>{run.previousSha || '无历史提交'}</dd>
        </div>
        <div>
          <dt>本次提交</dt>
          <dd>{run.sha}</dd>
        </div>
        <div>
          <dt>契约摘要</dt>
          <dd>{run.contract}</dd>
        </div>
        <div>
          <dt>配置摘要</dt>
          <dd>{run.config}</dd>
        </div>
      </dl>
      {run.previousSha && (
        <a
          target="_blank"
          rel="noreferrer"
          href={'https://github.com/' + repository + '/compare/' + run.previousSha + '...' + run.sha}
        >
          在 GitHub 比较代码
          <ArrowUpRight size={15} />
        </a>
      )}
    </section>
  )
}
