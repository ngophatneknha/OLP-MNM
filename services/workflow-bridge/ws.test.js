// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { generateKeyPairSync, sign } from 'node:crypto'
import { attachSocket, socketCount, parseFrame, frame } from './ws.js'
import { notify } from './events.js'

const open = (port) => new Promise((ok, fail) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
  const got = []
  ws.onmessage = (e) => got.push(e.data)
  ws.onopen = () => ok({ ws, got })
  ws.onerror = fail
})
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 20)); assert.ok(fn()) }

test('WebSocket: xác thực bằng tin đầu tiên, nhận nhịp khi notify, được dọn khi đóng; token sai bị đóng 4401', async () => {
  const srv = createServer((_, res) => res.end()).listen(0)
  attachSocket(srv, { verify: async (t) => { if (t !== 'tot') throw new Error('sai') } })
  const { port } = srv.address()
  const a = await open(port)
  a.ws.send(JSON.stringify({ token: 'tot' }))
  await until(() => a.got.includes('ready'))
  assert.equal(socketCount(), 1)
  notify()
  await until(() => a.got.includes('tick'))
  const b = await open(port)
  const closed = new Promise((ok) => { b.ws.onclose = (e) => ok(e.code) })
  b.ws.send(JSON.stringify({ token: 'gia' }))
  assert.equal(await closed, 4401)
  assert.ok(!b.got.includes('ready'))
  a.ws.close()
  await until(() => socketCount() === 0)
  srv.close()
})

test('WebSocket: đường dẫn khác /ws bị từ chối khi bắt tay', async () => {
  const srv = createServer((_, res) => res.end()).listen(0)
  attachSocket(srv, { verify: async () => {} })
  await assert.rejects(new Promise((ok, fail) => { const ws = new WebSocket(`ws://127.0.0.1:${srv.address().port}/khac`); ws.onopen = ok; ws.onerror = fail }))
  srv.close()
})

test('WebSocket: khung không che hoặc quá lớn bị coi là lỗi giao thức; khung che được giải đúng', () => {
  assert.throws(() => parseFrame(frame(0x1, 'x')), /che/)
  assert.throws(() => parseFrame(Buffer.from([0x81, 0xff])), /quá lớn/)
  const mask = Buffer.from([1, 2, 3, 4])
  const data = Buffer.from('chào').map((b, i) => b ^ mask[i % 4])
  const f = parseFrame(Buffer.concat([Buffer.from([0x81, 0x80 | data.length]), mask, data]))
  assert.equal(f.data.toString(), 'chào')
  assert.equal(parseFrame(Buffer.from([0x81, 0x85, 1, 2])), null, 'chưa đủ byte thì chờ')
})

test('verifyToken: chỉ nhận token RS256 ký bằng khóa trong JWKS của realm dxlab, còn hạn', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  const jwks = createServer((_, res) => res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }))).listen(0)
  process.env.KEYCLOAK_INTERNAL_URL = `http://127.0.0.1:${jwks.address().port}`
  const { verifyToken } = await import(`./ws.js?jwks=${Date.now()}`)
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwt = (claims, key = privateKey, header = { alg: 'RS256', kid: 'k1' }) => {
    const data = `${b64(header)}.${b64(claims)}`
    return `${data}.${sign('sha256', Buffer.from(data), key).toString('base64url')}`
  }
  const good = { sub: 'u1', iss: 'http://localhost:8081/realms/dxlab', exp: Math.floor(Date.now() / 1000) + 60 }
  assert.equal((await verifyToken(jwt(good))).sub, 'u1')
  await assert.rejects(verifyToken(jwt(good, other)), /chữ ký/)
  await assert.rejects(verifyToken(jwt({ ...good, exp: 1 })), /hết hạn/)
  await assert.rejects(verifyToken(jwt({ ...good, iss: 'http://x/realms/master' })), /realm/)
  await assert.rejects(verifyToken(jwt(good, privateKey, { alg: 'none', kid: 'k1' })), /thuật toán/)
  await assert.rejects(verifyToken('abc'), /sai dạng/)
  jwks.close()
})
