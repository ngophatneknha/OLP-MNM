// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
// Giao thức NATS và JetStream do thư viện @nats-io lo; ca thật nằm ở tests/trace.test.js (STREAM-01..06, profile stream).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { TLSSocket } from 'node:tls'
import { natsConnect, toMessage } from './stream.js'
import { newCa, newServerCert } from './pki.js'

// Máy chủ NATS giả chỉ đòi TLS như NATS thật (INFO bằng chữ thường, rồi bắt tay TLS trên cùng kết nối), ghi lại các lệnh CONNECT.
function tlsNats({ certPem, keyPem }) {
  const connects = []
  const srv = createServer((plain) => {
    plain.on('error', () => {})
    plain.write(`INFO ${JSON.stringify({ server_id: 'gia', version: '2.10.0', headers: true, tls_required: true, max_payload: 1048576 })}\r\n`)
    const sock = new TLSSocket(plain, { isServer: true, cert: certPem, key: keyPem })
    sock.on('error', () => {})
    sock.on('data', (chunk) => {
      for (const line of chunk.toString().split('\r\n')) {
        if (line.startsWith('CONNECT ')) connects.push(JSON.parse(line.slice(8)))
        if (line === 'PING') sock.write('PONG\r\n')
      }
    })
  })
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, connects, url: `nats://127.0.0.1:${srv.address().port}` })))
}

test('NATS TLS: chỉ tin CA riêng; thiếu CA hay CA lạ thì từ chối trước khi gửi mật khẩu', async () => {
  const ca = await newCa('nats')
  const { srv, connects, url } = await tlsNats(await newServerCert(ca, 'nats', ['localhost', '127.0.0.1']))
  try {
    const nc = await natsConnect(url, { user: 'bridge', pass: 'bi-mat', ca: ca.certPem })
    assert.deepEqual([connects[0].user, connects[0].pass, connects[0].tls_required], ['bridge', 'bi-mat', true])
    await nc.close()
    await assert.rejects(natsConnect(url, { user: 'bridge', pass: 'bi-mat', ca: '' }), /certificate|TLS/i)
    await assert.rejects(natsConnect(url, { user: 'bridge', pass: 'bi-mat', ca: (await newCa('khac')).certPem }), /certificate|TLS/i)
    assert.equal(connects.length, 1, 'chỉ lần có đúng CA mới gửi CONNECT (mật khẩu)')
  } finally { srv.close() }
})

test('tin sự kiện: chủ đề theo tổ chức và hành động, không có PII; mã tổ chức hay hành động lạ thì không ghép chủ đề', () => {
  const m = toMessage(['42', 'c0ffee00-0000-0000-0000-000000000000', '7', 'tam_ung', 'truong_phong', 'approve', 'running', 'orgb', '2026-11-27T10:00:00Z'])
  assert.equal(m.subject, 'dx.orgb.submission.approve')
  assert.equal(m.msgId, 'submission_event:42')
  assert.deepEqual(Object.keys(m.data).sort(), ['action', 'app_key', 'at', 'event_id', 'no', 'org', 'status', 'step_key', 'submission_id'])
  assert.equal(m.data.event_id, 42)
  assert.equal(toMessage(['1', 'x', '1', 'a', 's', 'approve', 'running', 'org.*', '2026-11-27T10:00:00Z']), null)
  assert.equal(toMessage(['1', 'x', '1', 'a', 's', 'appr ove', 'running', 'orgb', '2026-11-27T10:00:00Z']), null)
})

test('thư viện NATS: dùng @nats-io (3.x) ghim đúng số, không còn gói nats đã ngừng phát triển trong khai báo lẫn khóa', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'))
  const pkg = read('./package.json')
  for (const d of ['@nats-io/transport-node', '@nats-io/jetstream']) assert.match(pkg.dependencies[d], /^3\.\d+\.\d+$/, `${d} phải ghim đủ ba số`)
  assert.equal(pkg.dependencies.nats, undefined, 'gói nats đã ngừng phát triển')
  const lock = read('./package-lock.json')
  assert.equal(lock.packages['node_modules/nats'], undefined, 'khóa còn gói nats')
  assert.equal(lock.packages['node_modules/nkeys.js'], undefined, 'khóa còn nkeys.js')
  const dep = Object.entries(lock.packages).filter(([k, v]) => /nats|nkeys/.test(k) && v.deprecated)
  assert.deepEqual(dep, [], 'gói NATS bị đánh dấu deprecated')
})
