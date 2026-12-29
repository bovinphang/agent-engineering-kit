import {createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey} from 'jose'
import {identity} from './domain.js'

export function oidc(issuer:string,audience:string,key:JWTVerifyGetKey) {
  return async (token:string)=>{
    const {payload}=await jwtVerify(token,key,{
      issuer,audience,algorithms:['RS256','ES256','EdDSA'],
      requiredClaims:['sub','org','kind','exp','iat']
    })
    if(typeof payload.iat!=='number' || payload.iat>Date.now()/1000+30) throw new Error('签发时间无效')
    return identity.parse({id:payload.sub,org:payload.org,kind:payload.kind,github:payload.github_login})
  }
}

export function remoteOidc(issuer:string,audience:string,jwks:string) {
  const url=new URL(jwks)
  if(url.protocol!=='https:' || new URL(issuer).protocol!=='https:') throw new Error('OIDC 必须配置 HTTPS')
  return oidc(issuer,audience,createRemoteJWKSet(url))
}
