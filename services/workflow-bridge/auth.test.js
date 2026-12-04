// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { generateKeyPairSync, sign } from 'node:crypto'
import { rolesOf, claimsOf } from './cold.js'

const good = generateKeyPairSync('rsa', { modulusLength: 2048 })
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
let jwksServer
let authenticate
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (claims, key = good.privateKey, header = { alg: 'RS256', kid: 'k1' }) => {
  const data = `${b64(header)}.${b64(claims)}`
  return `${data}.${key ? sign('sha256', Buffer.from(data), key).toString('base64url') : ''}`
}
const claims = () => ({ sub: 'u1', iss: 'http://localhost:8081/realms/dxlab', azp: 'dxlab-app', realm_access: { roles: ['staff'] }, exp: Math.floor(Date.now() / 1000) + 60 })
const reqOf = (token) => ({ headers: token === undefined ? {} : { authorization: `Bearer ${token}` } })

before(async () => {
  jwksServer = createServer((_, res) => res.end(JSON.stringify({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }))).listen(0)
  process.env.KEYCLOAK_INTERNAL_URL = `http://127.0.0.1:${jwksServer.address().port}`
  ;({ authenticate } = await import(`./auth.js?t=${Date.now()}`))
})
after(() => jwksServer.close())

test('authenticate: token hợp lệ được đặt vào req.claims, không có tiêu đề thì claims rỗng', async () => {
  const req = reqOf(jwt(claims()))
  await authenticate(req)
  assert.equal(claimsOf(req).sub, 'u1')
  const anon = reqOf()
  await authenticate(anon)
  assert.deepEqual(claimsOf(anon), {})
})

test('authenticate (nghịch): token tự viết, tự ký bằng khóa lạ, alg none, hết hạn, sai dạng đều bị 401', async () => {
  const forged = { ...claims(), realm_access: { roles: ['director'] } }
  const bad = {
    'không chữ ký (alg none)': jwt(forged, null, { alg: 'none' }),
    'chữ ký rỗng': jwt(forged, null),
    'ký bằng khóa lạ': jwt(forged, stranger),
    'hết hạn': jwt({ ...forged, exp: 1 }),
    'sai dạng': 'abc',
  }
  for (const [name, token] of Object.entries(bad)) {
    const req = reqOf(token)
    await assert.rejects(authenticate(req), (err) => err.status === 401, name)
    assert.ok(!rolesOf(req).includes('director'), `${name}: không được có vai trò giám đốc`)
  }
  for (const [name, extra] of Object.entries({ 'iss lạ': { iss: 'http://evil.example/realms/dxlab' }, 'azp lạ': { azp: 'client-la' }, 'thiếu azp': { azp: undefined } })) {
    await assert.rejects(authenticate(reqOf(jwt({ ...forged, ...extra }))), (err) => err.status === 401, name)
  }
  const basic = { headers: { authorization: 'Basic YTpi' } }
  await assert.rejects(authenticate(basic), (err) => err.status === 401)
})
