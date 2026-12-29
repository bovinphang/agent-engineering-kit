import { useEffect, useState } from 'react'
import { Download, ChevronRight } from 'lucide-react'
import type { Panel, ActionProps } from './App'
import { dateText, type Audit } from './model'
import { Empty } from './ui'

const events: Record<string, string> = {
  'project.created': '接入项目',
  'project.updated': '修改策略',
  'candidate.synced': '同步候选',
  'candidate.superseded': '替换候选',
  'decision.approve': '批准交付',
  'decision.reject': '驳回候选',
  'ci.changed': '验证变化',
  'audit.exported': '导出记录',
}
export function AuditPage({
  api,
  project,
  roles,
  me,
  offline,
  failed,
  filter,
}: Panel & ActionProps & { filter: string }) {
  const [rows, setRows] = useState<Audit[]>()
  const [actor, setActor] = useState('')
  const [run, setRun] = useState(filter)
  const [event, setEvent] = useState('')
  const [day, setDay] = useState('')
  const [busy, setBusy] = useState(false)
  const canExport = roles.includes('auditor') && me.kind === 'human'
  useEffect(() => {
    let active = true
    api
      .audit(project.id)
      .then((values) => {
        if (active) setRows(values)
      })
      .catch((e) => {
        if (active) failed(e)
      })
    return () => {
      active = false
    }
  }, [api, project.id, failed])
  const shown = rows?.filter(
    (r) =>
      r.actor.includes(actor.trim()) &&
      (r.runId ?? '').includes(run.trim()) &&
      (!event || event === r.event) &&
      (!day || new Date(r.at).toDateString() === new Date(day + 'T00:00').toDateString()),
  )
  async function download() {
    setBusy(true)
    try {
      const all = await api.exportAudit(project.id)
      setRows(all)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }),
      )
      link.download = 'audit-' + project.id + '.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="surface">
      <div className="surface-head">
        <h2>
          操作历史 <small>保留 {project.retentionDays} 天</small>
        </h2>
        {canExport ? (
          <button className="secondary" disabled={busy || offline} onClick={download}>
            <Download size={16} />
            导出全部脱敏记录
          </button>
        ) : (
          <small>仅审计员可导出</small>
        )}
      </div>
      <div className="toolbar audit-filters">
        <input
          value={actor}
          type="search"
          placeholder="操作人员"
          aria-label="操作人员"
          onChange={(e) => setActor(e.target.value)}
        />
        <input
          value={run}
          type="search"
          placeholder="运行标识"
          aria-label="运行标识"
          onChange={(e) => setRun(e.target.value)}
        />
        <select value={event} aria-label="事件" onChange={(e) => setEvent(e.target.value)}>
          <option value="">全部事件</option>
          {[...new Set(rows?.map((r) => r.event))].map((key) => (
            <option key={key} value={key}>
              {events[key] ?? key}
            </option>
          ))}
        </select>
        <input type="date" aria-label="日期" value={day} onChange={(e) => setDay(e.target.value)} />
      </div>
      {!shown?.length ? (
        <Empty title={shown ? '没有匹配的事件' : offline ? '无法读取审计记录' : '正在读取记录…'} />
      ) : (
        shown.map((record) => (
          <details key={record.id}>
            <summary>
              <ChevronRight size={17} />
              <strong>{events[record.event] ?? record.event}</strong>
              <span>{record.actor}</span>
              <code>{record.runId ?? '项目级'}</code>
              <time>{dateText(record.at)}</time>
            </summary>
            <div className="snapshot">
              <strong>决策快照</strong>
              <pre>{JSON.stringify(record.snapshot, null, 2)}</pre>
            </div>
          </details>
        ))
      )}
    </section>
  )
}
