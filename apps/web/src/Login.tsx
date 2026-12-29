import { useEffect, useState } from 'react'
import { ArrowRight, KeyRound, ShieldCheck } from 'lucide-react'
import { Logo, Notice } from './ui'

const authority = import.meta.env.VITE_OIDC_AUTHORITY
const clientId = import.meta.env.VITE_OIDC_CLIENT_ID
const oidc = Boolean(authority && clientId)

async function manager() {
  const { UserManager, WebStorageStateStore, InMemoryWebStorage } = await import('oidc-client-ts')
  return new UserManager({
    authority,
    client_id: clientId,
    redirect_uri: location.origin + '/',
    scope: import.meta.env.VITE_OIDC_SCOPE || 'openid profile',
    response_type: 'code',
    automaticSilentRenew: false,
    loadUserInfo: false,
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    stateStore: new WebStorageStateStore({ store: sessionStorage }),
  })
}
export function Login({
  login,
  busy,
  error,
}: {
  login: (token: string) => void
  busy: boolean
  error: string
}) {
  const [token, setToken] = useState('')
  const [failure, setFailure] = useState('')
  const [connecting, setConnecting] = useState(false)
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (!oidc || !params.has('state') || !(params.has('code') || params.has('error'))) return
    const url = location.href
    history.replaceState(null, '', location.pathname)
    setConnecting(true)
    manager()
      .then((m) => m.signinRedirectCallback(url))
      .then((u) => login(u.access_token))
      .catch(() => setFailure('组织登录验证失败，请重新登录。'))
      .finally(() => setConnecting(false))
  }, [login])
  async function redirect() {
    setFailure('')
    setConnecting(true)
    try {
      await (await manager()).signinRedirect()
    } catch {
      setFailure('无法连接组织身份服务，请检查登录配置。')
      setConnecting(false)
    }
  }
  return (
    <main className="login">
      <div className="login-left">
        <Logo />
        <div>
          <div className="label">AGENT ENGINEERING KIT</div>
          <h1>
            从提交到交付
            <br />
            每一步都有据可查
          </h1>
        </div>
        <svg className="track" viewBox="0 0 550 220" fill="none" aria-hidden="true">
          <defs>
            <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="1" fill="#376769" />
            </pattern>
          </defs>
          <rect width="550" height="220" fill="url(#dots)" />
          <g stroke="#509792" strokeWidth="2">
            <path d="M0 110H550M77 110C146 110 109 46 186 46H344C427 46 377 110 460 110M189 110C242 110 225 175 285 175H380C442 175 425 110 495 110" />
            {[77, 189, 320, 460].map((x) => (
              <circle key={x} cx={x} cy="110" r="11" fill="#132e33" />
            ))}
            {[186, 344].map((x) => (
              <circle key={x} cx={x} cy="46" r="7" fill="#62e2bf" />
            ))}
            {[285, 380].map((x) => (
              <circle key={x} cx={x} cy="175" r="7" fill="#132e33" />
            ))}
          </g>
          <g transform="translate(320,110)">
            <circle r="37" stroke="#47bdab" strokeDasharray="3 6" />
            <circle r="27" fill="#68f4c8" />
            <path d="M-12 0l8 8 16-17" stroke="#123336" strokeWidth="4" />
          </g>
        </svg>
      </div>
      <div className="login-right">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setFailure('')
            login(token.trim())
            setToken('')
          }}
        >
          <ShieldCheck size={35} />
          <h2>登录团队空间</h2>
          <p>查看项目运行、审批候选提交和追溯审计记录。</p>
          {(error || failure) && <Notice>{failure || error}</Notice>}
          {oidc ? (
            <button type="button" className="primary" disabled={busy || connecting} onClick={redirect}>
              使用组织身份登录
              <ArrowRight />
            </button>
          ) : (
            <>
              <label>
                访问令牌
                <span className="with-icon">
                  <KeyRound />
                  <input
                    type="password"
                    autoComplete="off"
                    required
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="输入组织签发的访问令牌"
                  />
                </span>
              </label>
              <small>令牌仅保留在当前页面内存中，刷新后需重新登录。</small>
              <button className="primary" disabled={busy || !token.trim()}>
                {busy ? '正在核验…' : '进入工作台'}
                <ArrowRight />
              </button>
            </>
          )}
        </form>
      </div>
    </main>
  )
}
