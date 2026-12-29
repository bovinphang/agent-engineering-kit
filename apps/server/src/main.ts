import { Pool } from 'pg'
import { z } from 'zod'
import { remoteOidc } from './auth.js'
import { buildApp } from './api.js'
import { binding } from './domain.js'
import { verifyGithub, publishGithub } from './github.js'
import { migrate, reconcile } from './store.js'

function env(name:string) {
  const value=process.env[name]
  if(!value) throw new Error('缺少配置 '+name)
  return value
}

async function main() {
  const bindings=z.array(binding).min(1).parse(JSON.parse(env('AEK_PROJECT_BINDINGS')))
  const authenticate=remoteOidc(env('OIDC_ISSUER'),env('OIDC_AUDIENCE'),env('OIDC_JWKS_URL'))
  const provider={verify:verifyGithub,publish:publishGithub}
  const db=new Pool({connectionString:env('DATABASE_URL'),connectionTimeoutMillis:5000})
  db.on('error',()=>console.error('数据库连接中断'))
  const app=buildApp({db,bindings,authenticate,provider})
  try {
    await migrate(db)
    await app.listen({port:z.coerce.number().int().min(1).max(65535).parse(process.env.PORT??8787),host:process.env.HOST??'127.0.0.1'})
  } catch(e) {
    await db.end()
    throw e
  }
  let closing=false
  let timer:NodeJS.Timeout|undefined
  async function tick() {
    try {await reconcile(db,provider)} catch {console.error('服务对账失败，下一轮重试')}
    if(!closing) timer=setTimeout(tick,10000)
  }
  const shutdown=async()=>{
    if(closing) return
    closing=true
    clearTimeout(timer)
    await app.close()
    await db.end()
  }
  process.once('SIGINT',shutdown)
  process.once('SIGTERM',shutdown)
  void tick()
}
main().catch(()=>{console.error('服务启动失败，请核对环境配置与数据库连接');process.exitCode=1})
