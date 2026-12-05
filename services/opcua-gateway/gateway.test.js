// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cổng OPC UA (gateway.js) với máy chủ OPC UA thật (sim.js, node-opcua) chạy trong tiến trình; bridge được thay bằng fetch giả.
// Ca chạy thật trong Docker (số đo vào hệ thống, mở hồ sơ sửa chữa): tests/opcua.test.js.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseConfig, reading, forwarder, startGateway } from './gateway.js'
import { startSim } from './sim.js'

const dir = mkdtempSync(join(tmpdir(), 'opcua-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const TOKEN = 't'.repeat(32)
const MAP = JSON.stringify([{ node: 'ns=1;s=lo_hoi_1.nhiet_do', sensor: 'lo_hoi_1', token: TOKEN }])
const base = { OPCUA_ENDPOINT: 'opc.tcp://opcua-sim:4840/UA/dxlab', OPCUA_MAP: MAP }
let port = 48500
const quiet = () => {}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))
const timeout = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(`hết giờ: ${what}`) })])

/** Máy chủ OPC UA + cổng nối tới nó; fetch giả ghi lại mọi POST. */
async function rig(name, { insecure = false, trust = true, password = 'mat-khau-thu', gwPassword = password } = {}) {
  const sim = await startSim({ port: ++port, pkiDir: join(dir, name, 'srv'), host: 'localhost', user: 'dxlab', password, insecure, intervalMs: 200 })
  const posts = []
  const fetchImpl = async (url, init) => { posts.push({ url, token: init.headers['x-sensor-token'], body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }) }
  const cfg = parseConfig({ OPCUA_ENDPOINT: sim.endpoint, OPCUA_MAP: MAP, OPCUA_USER: 'dxlab', OPCUA_PASSWORD: gwPassword, OPCUA_PKI_DIR: join(dir, name, 'gw'), OPCUA_TRUST_CERT: trust ? sim.certificateFile : '', OPCUA_SAMPLING_MS: '200' })
  return { sim, posts, connect: () => timeout(startGateway(cfg, { fetchImpl, log: quiet, flushMs: 100 }), 30_000, 'nối OPC UA') }
}

test('OPC-U1 cấu hình sai bị từ chối trước khi nối: điểm nối, chính sách không an toàn, nút, mã cảm biến, token, tên/mật khẩu thiếu một nửa', () => {
  assert.equal(parseConfig(base).policy, 'Basic256Sha256')
  const bad = (env, re) => assert.throws(() => parseConfig({ ...base, ...env }), re)
  bad({ OPCUA_ENDPOINT: 'http://plc:4840' }, /OPCUA_ENDPOINT/)
  for (const p of ['None', 'Basic128Rsa15', 'Basic256']) bad({ OPCUA_SECURITY_POLICY: p }, /không an toàn/)
  bad({ OPCUA_MAP: '[]' }, /OPCUA_MAP/)
  bad({ OPCUA_MAP: 'khong-phai-json' }, /JSON/)
  bad({ OPCUA_MAP: JSON.stringify([{ node: 'lo_hoi', sensor: 'lo_hoi_1', token: TOKEN }]) }, /Mã nút/)
  bad({ OPCUA_MAP: JSON.stringify([{ node: 'ns=1;s=a', sensor: 'Lo-Hoi', token: TOKEN }]) }, /Mã cảm biến/)
  bad({ OPCUA_MAP: JSON.stringify([{ node: 'ns=1;s=a', sensor: 'lo_hoi', token: 'ngan' }]) }, /token/)
  bad({ OPCUA_MAP: JSON.stringify([{ node: 'ns=1;s=a', sensor: 'a1', token: TOKEN }, { node: 'ns=1;s=a', sensor: 'a2', token: TOKEN }]) }, /hai lần/)
  bad({ OPCUA_USER: 'dxlab' }, /OPCUA_PASSWORD/)
  bad({ OPCUA_SAMPLING_MS: '10' }, /OPCUA_SAMPLING_MS/)
})

test('OPC-U2 số đo: chỉ nhận giá trị số có trạng thái tốt; giờ đo của PLC chạy nhanh quá 5 phút thì bỏ, dùng giờ nhận', () => {
  const good = { isGood: () => true }
  const now = Date.parse('2026-12-04T10:00:00Z')
  assert.deepEqual(reading({ statusCode: good, value: { value: 61.5 }, sourceTimestamp: new Date(now - 1000) }, now), { value: 61.5, at: '2026-12-04T09:59:59.000Z' })
  assert.deepEqual(reading({ statusCode: good, value: { value: 7n } }, now), { value: 7 })
  assert.equal(reading({ statusCode: { isGood: () => false }, value: { value: 1 } }, now), null)
  assert.equal(reading({ statusCode: good, value: { value: 'abc' } }, now), null)
  assert.equal(reading({ statusCode: good, value: { value: Number.NaN } }, now), null)
  assert.deepEqual(reading({ statusCode: good, value: { value: 1 }, sourceTimestamp: new Date(now + 3600_000) }, now), { value: 1 })
})

test('OPC-U3 gửi tới bridge: lô tối đa 100; bridge sập (lỗi mạng, 5xx, 429) thì giữ lại rồi gửi bù; 4xx (token sai) thì bỏ, không gửi mãi', async () => {
  let mode = 'down'
  const sent = []
  const fetchImpl = async (url, init) => {
    if (mode === 'down') throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    if (mode === '503') return new Response('', { status: 503 })
    sent.push(JSON.parse(init.body).length)
    return new Response('{}', { status: mode === '401' ? 401 : 200 })
  }
  const fw = forwarder({ bridge: 'http://b', fetchImpl, log: quiet })
  const m = { sensor: 'lo_hoi_1', token: TOKEN }
  for (let i = 0; i < 150; i++) fw.push(m, { value: i })
  await fw.flush()
  assert.equal(fw.pending(), 150, 'bridge sập: không mất số đo')
  mode = '503'
  await fw.flush()
  assert.equal(fw.pending(), 150)
  mode = 'ok'
  await fw.flush()
  assert.deepEqual(sent, [100, 50])
  assert.equal(fw.stats.forwarded, 150)
  mode = '401'
  fw.push(m, { value: 1 })
  await fw.flush()
  assert.equal(fw.pending(), 0)
  assert.equal(fw.stats.rejected, 1)
  for (let i = 0; i < 1100; i++) fw.push(m, { value: i })
  assert.equal(fw.pending(), 1000, 'hàng đợi có giới hạn')
  assert.equal(fw.stats.dropped, 100)
})

test('OPC-U4 kênh an toàn (Basic256Sha256, SignAndEncrypt) với máy chủ được tin: giá trị đổi trên PLC tới bridge kèm đúng token cảm biến', async () => {
  const r = await rig('ok')
  const gw = await r.connect()
  try {
    assert.equal(gw.state.connected, true)
    r.sim.set('lo_hoi_1.nhiet_do', 95.5)
    for (let i = 0; i < 50 && !r.posts.some((p) => p.body.some((x) => x.value === 95.5)); i++) await sleep(100)
    const hit = r.posts.find((p) => p.body.some((x) => x.value === 95.5))
    assert.ok(hit, JSON.stringify(r.posts))
    assert.equal(hit.url, 'http://workflow-bridge:3000/telemetry/lo_hoi_1')
    assert.equal(hit.token, TOKEN)
    assert.ok(hit.body.every((x) => typeof x.value === 'number' && !Number.isNaN(Date.parse(x.at))))
    const session = gw.client._secureChannel
    assert.equal(String(session?.securityMode ?? gw.client.securityMode), '3', 'SignAndEncrypt')
  } finally { await gw.stop(); await r.sim.stop() }
})

test('OPC-U5 (nghịch) máy chủ có chứng thư chưa được tin bị từ chối: không nối, không có số đo nào đi tiếp', async () => {
  const r = await rig('lạ', { trust: false })
  try {
    await assert.rejects(r.connect(), /BadCertificateUntrusted/)
    assert.equal(r.posts.length, 0)
  } finally { await r.sim.stop() }
})

test('OPC-U6 (nghịch) máy chủ chỉ có kênh không mã hóa (None): cổng không lùi về kênh trần', async () => {
  const r = await rig('none', { insecure: true })
  try {
    await assert.rejects(r.connect(), /Cannot find an Endpoint matching/)
    assert.equal(r.posts.length, 0)
  } finally { await r.sim.stop() }
})

test('OPC-U7 (nghịch) sai mật khẩu OPC UA thì không mở được phiên', async () => {
  const r = await rig('sai', { gwPassword: 'mat-khau-sai-roi' })
  try {
    await assert.rejects(r.connect(), /BadUserAccessDenied|BadIdentityTokenRejected|BadIdentityTokenInvalid/)
    assert.equal(r.posts.length, 0)
  } finally { await r.sim.stop() }
})

test('OPC-U8 chứng thư của cổng mang đúng applicationUri cố định (không theo tên máy), nên dựng lại container vẫn khớp', async () => {
  const { X509Certificate } = await import('node:crypto')
  const { readFileSync } = await import('node:fs')
  const { APP_URI } = await import('./gateway.js')
  const r = await rig('uri')
  const gw = await r.connect()
  try {
    const cert = new X509Certificate(readFileSync(join(dir, 'uri', 'gw', 'own', 'certs', 'client_certificate.pem')))
    assert.match(cert.subjectAltName, new RegExp(`URI:${APP_URI}`))
  } finally { await gw.stop(); await r.sim.stop() }
})

test('OPC-U9 nút khai sai (không có trên máy chủ) không làm sập cổng: các nút còn lại vẫn chạy, lỗi ghi vào trạng thái', async () => {
  const sim = await startSim({ port: ++port, pkiDir: join(dir, 'u9', 'srv'), host: 'localhost', intervalMs: 200 })
  const posts = []
  const fetchImpl = async (url, init) => { posts.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }) }
  const map = JSON.stringify([{ node: 'ns=1;s=khong_co_nut_nay', sensor: 'khong_co', token: TOKEN }, { node: 'ns=1;s=tu_lanh_1.nhiet_do', sensor: 'tu_lanh_1', token: TOKEN }])
  const cfg = parseConfig({ OPCUA_ENDPOINT: sim.endpoint, OPCUA_MAP: map, OPCUA_PKI_DIR: join(dir, 'u9', 'gw'), OPCUA_TRUST_CERT: sim.certificateFile, OPCUA_SAMPLING_MS: '200' })
  const gw = await timeout(startGateway(cfg, { fetchImpl, log: quiet, flushMs: 100 }), 30_000, 'nối OPC UA')
  try {
    for (let i = 0; i < 50 && !posts.length; i++) await sleep(100)
    assert.ok(posts.length > 0, 'nút đúng vẫn gửi số đo')
    assert.match(gw.state.error ?? '', /khong_co_nut_nay: BadNodeIdUnknown/)
    assert.equal(gw.state.items, 1, 'chỉ đếm nút theo dõi được')
  } finally { await gw.stop(); await sim.stop() }
})
