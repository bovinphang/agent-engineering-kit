import test from 'node:test'
import assert from 'node:assert/strict'
import { SignJWT,generateKeyPair } from 'jose'
import { oidc,remoteOidc } from '../dist/auth.js'

test('只接受可信签名、颁发者、受众、时效和受管理的身份声明',async()=>{
  const {publicKey,privateKey}=await generateKeyPair('ES256')
  const issuer='https://example.invalid',audience='aek'
  const check=oidc(issuer,audience,async()=>publicKey)
  const token=(data={},key=privateKey)=>new SignJWT({iss:issuer,aud:audience,sub:'alice',org:'sample',kind:'human',github_login:'a',exp:Math.floor(Date.now()/1000)+600,...data})
    .setProtectedHeader({alg:'ES256'}).setIssuedAt().sign(key)
  assert.deepEqual(await check(await token()),{id:'alice',kind:'human',org:'sample',github:'a'})
  for(const change of [{iss:'evil'},{aud:'other'},{exp:0},{org:null},{kind:'admin'}])
    await assert.rejects(check(await token(change)))
  await assert.rejects(check(await token({},(await generateKeyPair('ES256')).privateKey)))
  assert.throws(()=>remoteOidc(issuer,audience,'http://example.invalid'))
})
