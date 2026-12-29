import type { Session, Project, Run, Audit, Config, Decision } from './model'

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function errorText(e: unknown) {
  return e instanceof HttpError ? e.message : '连接中断，请检查网络或平台地址。'
}
export function client(token: string) {
  async function send<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
    const response = await fetch('/api' + path, {
      method,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: 'Bearer ' + token,
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    })
    if (response.status === 401) throw new HttpError(401, '登录凭据无效或已过期，请重新登录。')
    const result = await response.json().catch(() => null)
    if (!response.ok)
      throw new HttpError(
        response.status,
        response.status === 403
          ? '无访问权限，请联系项目管理员。'
          : response.status === 409
            ? '候选或项目版本已变化，请刷新后重新核对。'
            : typeof result?.error === 'string'
              ? result.error
              : '请求失败，请重试。',
      )
    if (result == null) throw new HttpError(502, '平台响应无效，请检查 API 配置。')
    return result as T
  }
  const project = (id: string) => '/projects/' + encodeURIComponent(id)
  const run = (id: string, rid: string) => project(id) + '/runs/' + encodeURIComponent(rid)
  return {
    me: () => send<Session>('/me'),
    projects: () => send<Project[]>('/projects'),
    create: (config: Config) => send<Project>('/projects', 'POST', config),
    update: (id: string, config: Config & { version: number; reason: string }) =>
      send<Project>(project(id), 'PUT', config),
    runs: (id: string) => send<Run[]>(project(id) + '/runs'),
    refresh: (id: string, rid: string) => send<Run>(run(id, rid) + '/refresh', 'POST', {}),
    decide: (
      id: string,
      rid: string,
      data: { decision: Decision['decision']; requestId: string; reason: string; version: number },
    ) => send<Run>(run(id, rid) + '/decisions', 'POST', data),
    audit: (id: string) => send<Audit[]>(project(id) + '/audit'),
    exportAudit: (id: string) => send<Audit[]>(project(id) + '/audit/export', 'POST', {}),
  }
}
export type Api = ReturnType<typeof client>
