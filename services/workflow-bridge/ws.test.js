// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { generateKeyPairSync, sign } from 'node:crypto'
import { attachSocket, socketCount, clientIp } from './ws.js'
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

test('WebSocket: tin nhị phân hay quá 16 KB bị đóng kết nối', async () => {
  const srv = createServer((_, res) => res.end()).listen(0)
  attachSocket(srv, { verify: async () => {} })
  const { port } = srv.address()
  for (const msg of [new Uint8Array([1, 2, 3]), 'x'.repeat(17 * 1024)]) {
    const { ws } = await open(port)
    const closed = new Promise((ok) => { ws.onclose = (e) => ok(e.code) })
    ws.send(msg)
    assert.ok([1003, 1009].includes(await closed))
  }
  assert.equal(socketCount(), 0)
  srv.close()
})

test('verifyToken: chỉ nhận token RS256 ký bằng khóa trong JWKS của realm dxlab, còn hạn', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  const jwks = createServer((_, res) => res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }))).listen(0)
  t.after(() => { jwks.closeAllConnections(); jwks.close() })
  process.env.KEYCLOAK_INTERNAL_URL = `http://127.0.0.1:${jwks.address().port}`
  const { verifyToken } = await import(`./auth.js?jwks=${Date.now()}`)
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwt = (claims, key = privateKey, header = { alg: 'RS256', kid: 'k1' }) => {
    const data = `${b64(header)}.${b64(claims)}`
    return `${data}.${sign('sha256', Buffer.from(data), key).toString('base64url')}`
  }
  const good = { sub: 'u1', iss: 'http://localhost:8081/realms/dxlab', azp: 'dxlab-app', exp: Math.floor(Date.now() / 1000) + 60 }
  assert.equal((await verifyToken(jwt(good))).sub, 'u1')
  await assert.rejects(verifyToken(jwt(good, other)), /chữ ký/)
  await assert.rejects(verifyToken(jwt({ ...good, exp: 1 })), /hết hạn/)
  await assert.rejects(verifyToken(jwt({ ...good, iss: 'http://x/realms/master' })), /realm/)
  await assert.rejects(verifyToken(jwt({ ...good, iss: 'http://evil/realms/dxlab' })), /iss lạ/, 'đuôi /realms/dxlab không đủ, iss phải nằm trong danh sách')
  await assert.rejects(verifyToken(jwt({ ...good, azp: 'client-la' })), /azp lạ/)
  await assert.rejects(verifyToken(jwt({ ...good, azp: undefined })), /azp lạ/)
  process.env.JWT_EXTRA_ISSUERS = 'https://localhost:8444/realms/dxlab/'
  assert.equal((await verifyToken(jwt({ ...good, iss: 'https://localhost:8444/realms/dxlab' }))).sub, 'u1', 'issuer thêm qua .env')
  delete process.env.JWT_EXTRA_ISSUERS
  await assert.rejects(verifyToken(jwt(good, privateKey, { alg: 'none', kid: 'k1' })), /thuật toán/)
  await assert.rejects(verifyToken('abc'), /sai dạng/)
})

test('WebSocket: đóng kết nối 4401 đúng lúc token hết hạn', async () => {
  const srv = createServer((_, res) => res.end()).listen(0)
  attachSocket(srv, { verify: async () => ({ exp: Date.now() / 1000 + 0.4 }) })
  const { ws, got } = await open(srv.address().port)
  const closed = new Promise((ok) => { ws.onclose = (e) => ok(e.code) })
  ws.send(JSON.stringify({ token: 'x' }))
  await until(() => got.includes('ready'))
  assert.equal(await closed, 4401)
  await until(() => socketCount() === 0)
  srv.close()
})

test('WebSocket (nghịch): kết nối chưa xác thực cũng bị đếm, quá giới hạn thì 503; giới hạn theo IP', async () => {
  const srv = createServer((_, res) => res.end()).listen(0)
  attachSocket(srv, { verify: async () => {}, maxClients: 3, maxPerIp: 2 })
  const { port } = srv.address()
  const a = await open(port)
  const b = await open(port) // cả hai chưa gửi token: vẫn chiếm chỗ
  assert.equal(socketCount(), 0, 'chưa ai xác thực')
  await assert.rejects(open(port), 'IP này đã có 2 kết nối chờ: kết nối thứ 3 bị từ chối 503')
  a.ws.close()
  let c
  for (let i = 0; i < 50 && !c; i++) { c = await open(port).catch(() => null); if (!c) await new Promise((ok) => setTimeout(ok, 20)) } // chỗ của a được trả lại sau khi đóng
  assert.ok(c, 'chỗ của kết nối đã đóng phải được trả lại')
  c.ws.close(); b.ws.close()
  srv.close()
})

test('WebSocket: tổng số kết nối (kể cả chưa xác thực) không vượt maxClients', async () => {
  const srv = createServer((_, res) => res.end()).listen(0)
  attachSocket(srv, { verify: async () => {}, maxClients: 2, maxPerIp: 100 })
  const { port } = srv.address()
  const a = await open(port)
  const b = await open(port)
  await assert.rejects(open(port))
  a.ws.close(); b.ws.close()
  srv.close()
})

test('clientIp: X-Forwarded-For chỉ được tin khi kết nối đến từ proxy tin cậy', () => {
  const req = (peer, xff) => ({ socket: { remoteAddress: peer }, headers: xff ? { 'x-forwarded-for': xff } : {} })
  const none = () => false
  const apisix = (ip) => ip === '172.20.0.5'
  assert.equal(clientIp(req('::ffff:10.0.0.9', '1.2.3.4'), none), '10.0.0.9', 'không tin tiêu đề từ nguồn bất kỳ')
  assert.equal(clientIp(req('172.20.0.9', '1.2.3.4'), apisix), '172.20.0.9', 'peer không phải proxy tin cậy')
  assert.equal(clientIp(req('172.20.0.5', '6.6.6.6, 1.2.3.4'), apisix), '1.2.3.4', 'lấy mục cuối do proxy ghi')
  assert.equal(clientIp(req('172.20.0.5'), apisix), '172.20.0.5')
})
