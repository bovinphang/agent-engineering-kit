import { useState } from 'react'
import { Plus, Trash2, Settings2, Users, GitFork } from 'lucide-react'
import type { ActionProps } from './App'
import { HttpError, errorText } from './api'
import {
  dateText,
  roleNames,
  type Member,
  type Project,
  type Run,
  type Session,
  type Role,
  type Config,
} from './model'
import { Dialog, Notice } from './ui'

type Props = ActionProps & {
  project?: Project
  runs: Run[]
  me: Session
  readonly: boolean
  cancel: () => void
  saved: (p: Project) => Promise<void>
}
const labels = {
  name: '项目名称',
  repository: 'GitHub 仓库',
  workflow: '工作流路径',
  risk: '风险级别',
  required: '审批人数',
  ttlHours: '批准有效期（小时）',
  retentionDays: '审计保留期（天）',
  members: '成员权限',
}
function initial(p: Project | undefined, id: string): Config {
  if (p) {
    const { name, repository, workflow, risk, required, ttlHours, retentionDays, members } = p
    return { name, repository, workflow, risk, required, ttlHours, retentionDays, members }
  }
  return {
    name: '',
    repository: '',
    workflow: '.github/workflows/ci.yml',
    risk: 'standard',
    required: 1,
    ttlHours: 24,
    retentionDays: 90,
    members: [
      { id, roles: ['admin'] },
      { id: '', roles: ['approver'] },
    ],
  }
}
function validate(draft: Config, creator?: string) {
  if (!draft.name.trim()) return '请填写项目名称。'
  if (!/^[\w-]+\/[\w.-]+$/.test(draft.repository)) return '仓库格式应为 owner/repo。'
  if (!/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(draft.workflow))
    return '请填写 .github/workflows/ 下的 YAML 工作流路径。'
  if (draft.members.some((m) => !m.roles.length || !/^[\w.:@|+-]+$/.test(m.id)))
    return '每位成员需有效的组织身份标识与至少一个角色。'
  if (new Set(draft.members.map((m) => m.id)).size !== draft.members.length)
    return '同一成员请合并角色。'
  if (!draft.members.some((m) => m.roles.includes('admin') && (!creator || creator === m.id)))
    return creator ? '请保留创建者的管理员角色。' : '请至少保留一名管理员。'
  if (draft.members.filter((m) => m.roles.includes('approver')).length < draft.required)
    return '审批成员数量不足，请添加独立审批人。'
  return ''
}
export function Settings({ project, runs, me, readonly, cancel, saved, api, failed, refresh }: Props) {
  const [base, setBase] = useState(project)
  const [draft, setDraft] = useState(() => initial(project, me.id))
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const stale = project?.version !== base?.version
  const changed = (Object.keys(labels) as (keyof Config)[]).filter(
    (k) => !base || JSON.stringify(base[k]) !== JSON.stringify(draft[k]),
  )
  const affected = runs.filter((r) => !r.superseded)
  const update = (i: number, m: Member) =>
    setDraft({ ...draft, members: draft.members.map((member, j) => (i === j ? m : member)) })
  function reset() {
    setBase(project)
    setDraft(initial(project, me.id))
    setReason('')
    setError('')
  }
  function inspect() {
    const message = validate(draft, base ? undefined : me.id)
    setError(message)
    if (!message && !stale && !readonly && changed.length) setPreview(true)
  }
  async function submit() {
    if (busy || stale || readonly) return
    setBusy(true)
    try {
      const result = base
        ? await api.update(base.id, { ...draft, version: base.version, reason: reason.trim() })
        : await api.create(draft)
      setPreview(false)
      await saved(result)
    } catch (e) {
      setError(errorText(e))
      if (e instanceof HttpError && e.status === 409) await refresh()
      if (!(e instanceof HttpError) || e.status === 401 || e.status === 403) failed(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="stack settings"
      onSubmit={(e) => {
        e.preventDefault()
        inspect()
      }}
    >
      {readonly && <Notice>当前为只读，仅在线管理员可修改设置。</Notice>}
      {stale && (
        <Notice>
          策略已更新，请先重新载入。
          <button className="link" type="button" onClick={reset}>
            载入最新设置
          </button>
        </Notice>
      )}
      <fieldset disabled={readonly || busy || stale} className="stack">
        <section className="surface pad">
          <h2>
            <GitFork />
            仓库绑定
          </h2>
          <div className="fields">
            {(['name', 'repository', 'workflow'] as const).map((k) => (
              <label key={k}>
                {labels[k]}
                <input
                  value={draft[k]}
                  maxLength={k === 'name' ? 100 : 200}
                  readOnly={!!base && k !== 'name'}
                  required
                  placeholder={k === 'repository' ? 'owner/repo' : undefined}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <p className="small">
            {!base
              ? '需使用平台授权的仓库和工作流。绑定后如需更换，请新建项目。'
              : runs[0]
                ? '最近同步 ' + dateText(runs[0].updatedAt) + ' · ' + (runs[0].ci.reason || 'CI 已连接')
                : '已绑定，等待首个运行同步。'}
          </p>
        </section>
        <section className="surface pad">
          <h2>
            <Settings2 />
            审批策略
          </h2>
          <div className="fields">
            <label>
              风险级别
              <select
                value={draft.risk}
                onChange={(e) => {
                  const risk = e.target.value as Config['risk']
                  setDraft({
                    ...draft,
                    risk,
                    required: risk === 'regulated' ? Math.max(2, draft.required) : draft.required,
                  })
                }}
              >
                <option value="basic">基础</option>
                <option value="standard">标准</option>
                <option value="regulated">受监管</option>
              </select>
            </label>
            {(['required', 'ttlHours', 'retentionDays'] as const).map((k) => (
              <label key={k}>
                {labels[k]}
                <input
                  required
                  type="number"
                  min={k === 'required' && draft.risk === 'regulated' ? 2 : 1}
                  max={{ required: 20, ttlHours: 8760, retentionDays: 3650 }[k]}
                  value={draft[k] || ''}
                  onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
        </section>
        <section className="surface pad">
          <div className="row between">
            <h2>
              <Users />
              成员与角色
            </h2>
            <button
              type="button"
              className="secondary"
              disabled={draft.members.length >= 500}
              onClick={() => setDraft({ ...draft, members: [...draft.members, { id: '', roles: [] }] })}
            >
              <Plus size={16} />
              添加成员
            </button>
          </div>
          <p className="small">使用组织身份标识。管理员不会自动获得审批权限，参与者不能自批。</p>
          {draft.members.map((m, i) => (
            <div className="member" key={i}>
              <input
                aria-label={'成员 ' + (i + 1)}
                placeholder="组织身份标识"
                required
                maxLength={128}
                value={m.id}
                onChange={(e) => update(i, { ...m, id: e.target.value })}
              />
              {(Object.keys(roleNames) as Role[]).map((role) => (
                <label key={role}>
                  <input
                    type="checkbox"
                    checked={m.roles.includes(role)}
                    onChange={(e) =>
                      update(i, {
                        ...m,
                        roles: e.target.checked ? [...m.roles, role] : m.roles.filter((r) => r !== role),
                      })
                    }
                  />
                  {roleNames[role]}
                </label>
              ))}
              <button
                className="icon danger"
                aria-label={'移除成员 ' + (i + 1)}
                type="button"
                onClick={() => setDraft({ ...draft, members: draft.members.filter((_, j) => j !== i) })}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </section>
        {base && (
          <label>
            变更原因
            <input value={reason} required maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
      </fieldset>
      {error && !preview && <Notice>{error}</Notice>}
      <div className="row end">
        <button type="button" className="secondary" onClick={cancel}>
          返回总览
        </button>
        <button
          className="primary"
          disabled={readonly || stale || !changed.length || busy || (!!base && !reason.trim())}
        >
          预览变更
        </button>
      </div>
      {preview && (
        <Dialog title="确认项目变更" close={() => setPreview(false)} busy={busy}>
          <p>
            {draft.name} · {draft.repository}
          </p>
          <dl>
            {changed.map((k) => (
              <div key={k}>
                <dt>{labels[k]}</dt>
                <dd>
                  {k === 'members'
                    ? draft.members
                        .map((m) => m.id + ' · ' + m.roles.map((r) => roleNames[r]).join('、'))
                        .join('；')
                    : String(draft[k])}
                </dd>
              </div>
            ))}
          </dl>
          {base && (
            <p>
              策略版本将更新，以下 {affected.length} 个候选需重新同步。
              {affected.map((r) => r.id).join('、')}
            </p>
          )}
          {(error || stale || readonly) && (
            <Notice>{error || '设置或权限已变化，请关闭后重新核对。'}</Notice>
          )}
          <div className="row end">
            <button
              type="button"
              className="secondary"
              autoFocus
              disabled={busy}
              onClick={() => setPreview(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || stale || readonly}
              onClick={submit}
            >
              确认保存
            </button>
          </div>
        </Dialog>
      )}
    </form>
  )
}
