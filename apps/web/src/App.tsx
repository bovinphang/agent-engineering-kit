import { useCallback, useEffect, useRef, useState } from 'react'
import {
  LayoutDashboard,
  Route,
  UserRoundCheck,
  History,
  Settings2,
  RefreshCw,
  ChevronRight,
  LogOut,
  Plus,
  Layers,
  ChevronDown,
  CloudOff,
} from 'lucide-react'
import { client, HttpError, errorText, type Api } from './api'
import { dateText, type Project, type Run, type Session, type Role } from './model'
import { Logo, Empty, Notice } from './ui'
import { Login } from './Login'
import { Overview } from './Overview'
import { RunPage } from './RunPage'
import { AuditPage } from './AuditPage'
import { Settings } from './Settings'

const tabs = [
  ['overview', '项目总览', LayoutDashboard],
  ['run', '运行详情', Route],
  ['approval', '审批中心', UserRoundCheck],
  ['audit', '审计记录', History],
  ['settings', '项目设置', Settings2],
] as const
type Tab = (typeof tabs)[number][0]
type Auth = { api: Api; me: Session }
type Snapshot = { projects: Project[]; id: string; runs: Run[]; at: string }
export type Panel = { project: Project; roles: Role[]; me: Session; runs: Run[]; offline: boolean }
export type ActionProps = {
  api: Api
  refresh: (id?: string) => Promise<void>
  failed: (e: unknown) => void
}

export function App() {
  const [auth, setAuth] = useState<Auth>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const login = useCallback(async (token: string) => {
    setBusy(true)
    setError('')
    try {
      const api = client(token),
        me = await api.me()
      setAuth({ api, me })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])
  const logout = useCallback((reason = '') => {
    setAuth(undefined)
    setError(reason)
  }, [])
  return auth ? (
    <Workspace {...auth} logout={logout} />
  ) : (
    <Login login={login} busy={busy} error={error} />
  )
}

function Workspace({ api, me, logout }: Auth & { logout: (reason?: string) => void }) {
  const [data, setData] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [tab, setTab] = useState<Tab>('overview')
  const [creating, setCreating] = useState(false)
  const [rid, setRid] = useState('')
  const [loading, setLoading] = useState(false)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [revision, setRevision] = useState(0)
  const request = useRef(0)
  const title = useRef<HTMLHeadingElement>(null)
  const project = data?.projects.find((p) => p.id === data.id)
  const roles = project?.members.find((m) => m.id === me.id)?.roles ?? []
  const id = data?.id ?? ''
  function go(page: Tab, run?: Run) {
    setTab(page)
    setCreating(false)
    setNotice('')
    if (run) setRid(run.id)
    else if (page === 'approval' || page === 'audit') setRid('')
    title.current?.focus()
  }
  const failed = useCallback(
    (e: unknown) => {
      if (e instanceof HttpError && e.status === 401) {
        logout(errorText(e))
        return
      }
      if (e instanceof HttpError && e.status === 403) {
        setData(undefined)
        setCreating(false)
        setTab('overview')
      }
      setError(errorText(e))
    },
    [logout],
  )
  const refresh = useCallback(
    async (target = id) => {
      const seq = ++request.current
      setLoading(true)
      try {
        const projects = await api.projects()
        if (seq !== request.current) return
        // Clear data as soon as membership is revoked, before fetching another project.
        if (id && !projects.some((p) => p.id === id)) {
          setData({ projects, id: '', runs: [], at: new Date().toISOString() })
          setCreating(false)
          setTab('overview')
          setRid('')
          setNotice('')
          setError('')
          return
        }
        const current = projects.find((p) => p.id === target) ?? projects[0]
        const runs = current ? await api.runs(current.id) : []
        if (seq !== request.current) return
        setData({
          projects,
          id: current?.id ?? '',
          runs: runs.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
          at: new Date().toISOString(),
        })
        setError('')
        setOffline(!navigator.onLine)
      } catch (e) {
        if (seq === request.current) failed(e)
      } finally {
        if (seq === request.current) setLoading(false)
      }
    },
    [api, id, failed],
  )
  useEffect(() => {
    if (!id) void refresh()
    const retry = () => void refresh()
    const stop = () => {
      setOffline(true)
      request.current++
      setLoading(false)
    }
    window.addEventListener('offline', stop)
    window.addEventListener('online', retry)
    const timer = setInterval(() => {
      if (navigator.onLine) retry()
    }, 45000)
    return () => {
      clearInterval(timer)
      window.removeEventListener('offline', stop)
      window.removeEventListener('online', retry)
    }
  }, [refresh, id])
  function reload() {
    setNotice('')
    setRevision((v) => v + 1)
    void refresh()
  }
  const blocked = offline || !!error
  const actions = { api, refresh, failed }
  const panel = project && data ? { project, roles, me, runs: data.runs, offline: blocked } : null
  const pageTitle = creating ? '接入项目' : tabs.find(([key]) => key === tab)![1]
  return (
    <div className="app">
      <aside className="sidebar">
        <Logo />
        {data && !!data.projects.length && (
          <label className="switcher">
            <Layers size={18} />
            <select
              aria-label="切换项目"
              value={id}
              disabled={loading}
              onChange={(e) => {
                const next = e.target.value
                setRid('')
                go('overview')
                void refresh(next)
              }}
            >
              {data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
        )}
        <nav>
          {tabs.map(([key, label, Icon]) => (
            <button
              key={key}
              disabled={!project}
              onClick={() => go(key)}
              aria-current={!creating && tab === key ? 'page' : undefined}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>
        <footer>
          <div className="profile">
            <b>{me.id[0]?.toUpperCase()}</b>
            <span>
              <strong>{me.id}</strong>
              <small>{me.org}</small>
            </span>
            <button className="icon" aria-label="退出登录" onClick={() => logout()}>
              <LogOut size={17} />
            </button>
          </div>
        </footer>
      </aside>
      <main className="content">
        <div className="topbar">
          <span className="row crumb">
            {me.org}
            <ChevronRight size={15} />
            {project?.name ?? '团队空间'}
          </span>
          <span className="row">
            <small>
              {blocked ? (
                <>
                  <CloudOff size={14} />
                  无法核验
                </>
              ) : data ? (
                '同步于 ' + dateText(data.at)
              ) : (
                '正在连接'
              )}
            </small>
            <button
              className="icon"
              aria-label="刷新数据"
              title="刷新数据"
              disabled={loading}
              onClick={reload}
            >
              <RefreshCw size={17} className={loading ? 'spin' : ''} />
            </button>
          </span>
        </div>
        <div className="container">
          <div className="page-head row between">
            <h1 tabIndex={-1} ref={title}>
              {pageTitle}
            </h1>
            {me.canCreate && !creating && data && tab === 'overview' && project && (
              <button disabled={blocked} className="primary" onClick={() => setCreating(true)}>
                <Plus size={16} />
                接入项目
              </button>
            )}
          </div>
          {blocked && (
            <Notice>
              {error || '网络已断开，恢复后请重新核对最新状态。'}{' '}
              {data && '只读快照 · ' + dateText(data.at)}
            </Notice>
          )}
          {notice && (
            <div className="ok" role="status">
              {notice}
            </div>
          )}
          {!data ? (
            <Empty
              title={loading ? '正在读取项目…' : '暂时无法读取项目'}
              onClick={loading ? undefined : reload}
              action="重新连接"
            />
          ) : creating || tab === 'settings' ? (
            <Settings
              {...actions}
              key={creating ? 'new' : id}
              project={creating ? undefined : project}
              me={me}
              runs={creating ? [] : data.runs}
              readonly={blocked || (!creating && !roles.includes('admin')) || me.kind !== 'human'}
              cancel={() => go('overview')}
              saved={async (p) => {
                setRid('')
                go('overview')
                setNotice('项目设置已保存。')
                await refresh(p.id)
              }}
            />
          ) : !panel ? (
            <Empty
              title="还没有可访问的项目"
              action="接入首个项目"
              onClick={me.canCreate && !blocked ? () => setCreating(true) : undefined}
            >
              {me.canCreate
                ? '绑定仓库与工作流，配置首批成员和审批策略。'
                : '请联系项目管理员，将当前账号加入项目。'}
            </Empty>
          ) : tab === 'overview' ? (
            <Overview {...panel} key={id} open={(r, approval) => go(approval ? 'approval' : 'run', r)} />
          ) : tab === 'audit' ? (
            <AuditPage filter={rid} {...panel} {...actions} key={id + ':' + revision} />
          ) : (
            <RunPage
              {...panel}
              {...actions}
              key={id + ':' + tab}
              mode={tab}
              rid={rid}
              select={setRid}
              navigate={go}
              notify={setNotice}
            />
          )}
          <div className="disclaimer">仅提供交付判定 · 合并与发布由仓库策略控制</div>
        </div>
      </main>
    </div>
  )
}
