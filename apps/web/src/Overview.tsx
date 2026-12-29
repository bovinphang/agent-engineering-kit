import { useState } from 'react'
import { ArrowUpRight, FolderGit2, GitBranch, Search, ListFilter, ChevronRight } from 'lucide-react'
import {
  gateLabels,
  gateStatus,
  dateText,
  approvalBlock,
  type Session,
  type Role,
  type Project,
  type Run,
  type Status,
} from './model'
import { Badge, Commit, Empty } from './ui'

type Props = {
  project: Project
  roles: Role[]
  me: Session
  runs: Run[]
  offline: boolean
  open: (run: Run, approval?: boolean) => void
}
export function Overview({ project, roles, me, runs, offline, open }: Props) {
  const [text, setText] = useState('')
  const [filter, setFilter] = useState<Status | 'all' | 'mine'>('all')
  const [branch, setBranch] = useState('')
  const mine = (run: Run) =>
    !offline && run.gate.status === 'approval' && !approvalBlock(run, me, roles, project.ttlHours)
  const visible = runs.filter(
    (r) =>
      (filter === 'all' || (filter === 'mine' ? mine(r) : gateStatus(r, offline) === filter)) &&
      (!branch || branch === r.branch) &&
      [r.sha, r.actor, r.id, r.branch, project.repository].some((x) =>
        x.toLowerCase().includes(text.trim().toLowerCase()),
      ),
  )
  const options = [
    ['all', '全部运行', runs.length],
    ['mine', '待我审批', runs.filter(mine).length],
    ['failed', '验证失败', runs.filter((r) => r.gate.status === 'failed').length],
    ['ready', '可交付', runs.filter((r) => r.gate.ok).length],
  ] as const
  return (
    <>
      <section className="metrics" aria-label="运行统计">
        {options.map(([id, name, value]) => (
          <button key={id} aria-pressed={id === filter} className={id} onClick={() => setFilter(id)}>
            <span>{name}</span>
            <strong>{offline && id !== 'all' ? '—' : value}</strong>
            <ArrowUpRight size={17} />
          </button>
        ))}
      </section>
      <section className="surface">
        <div className="surface-head">
          <h2>
            <FolderGit2 size={19} />
            {project.repository}
          </h2>
          <strong className="small">
            最近运行 {visible.length} / {runs.length}
          </strong>
        </div>
        <div className="toolbar">
          <label className="with-icon grow">
            <Search />
            <input
              type="search"
              aria-label="搜索仓库、提交、运行或人员"
              placeholder="搜索仓库、提交、运行或人员"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <label className="with-icon">
            <GitBranch />
            <select aria-label="分支筛选" value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">所有分支</option>
              {[...new Set(runs.map((r) => r.branch))].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
          <label className="with-icon">
            <ListFilter />
            <select
              aria-label="状态筛选"
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
            >
              <option value="all">所有状态</option>
              <option value="mine">待我审批</option>
              {Object.entries(gateLabels).map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {visible.length ? (
          <div className="run-table">
            <div className="rubric run-row" aria-hidden="true">
              <span>运行 / 提交</span>
              <span>分支与提交者</span>
              <span>审批</span>
              <span>交付判定</span>
              <span>更新时间</span>
              <span />
            </div>
            {visible.map((run) => (
              <button key={run.id} className="run-row" onClick={() => open(run, filter === 'mine')}>
                <span>
                  <b>{run.id}</b>
                  <Commit sha={run.sha} />
                </span>
                <span>
                  <span className="row">
                    <GitBranch size={14} />
                    {run.branch}
                  </span>
                  <small>{run.actor}</small>
                </span>
                <span>
                  {run.gate.approved} / {run.gate.required}
                </span>
                <span>
                  <Badge status={gateStatus(run, offline)} />
                </span>
                <time>{dateText(run.updatedAt)}</time>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        ) : runs.length ? (
          <Empty
            title="没有符合条件的运行"
            action="清除筛选"
            onClick={() => {
              setText('')
              setFilter('all')
              setBranch('')
            }}
          />
        ) : (
          <Empty title="尚未收到候选提交">请开发者从已绑定仓库同步首个运行。</Empty>
        )}
      </section>
    </>
  )
}
