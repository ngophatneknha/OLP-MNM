// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { toEntity, entityId, fromEntity, parseQ, checkEndpoint, allowList, deliver, blockedIp, safeLookup, postJson, decodePath, insertSubscriptionSql, claimNotifySql, handleNgsi } from './ngsi.js'

const S = { key: 'lanh_1', name: 'Tủ lạnh', unit: '°C', threshold: 8, direction: 'above', last_value: 12, last_at: '2026-11-16T01:00:00Z', lat: 10.8, lon: 106.7, alarm: true }

test('NGSI-LD: id dạng URN, kiểu Device, Property có unitCode và observedAt, kinh độ đứng trước trong GeoProperty', () => {
  const e = toEntity('default', S)
  assert.equal(e.id, 'urn:ngsi-ld:Device:default:lanh_1')
  assert.equal(e.id, entityId('default', 'lanh_1'))
  assert.equal(e.type, 'Device')
  assert.deepEqual(e.value, { type: 'Property', value: 12, unitCode: '°C', observedAt: '2026-11-16T01:00:00.000Z' })
  assert.deepEqual(e.location, { type: 'GeoProperty', value: { type: 'Point', coordinates: [106.7, 10.8] } })
  assert.equal(e.alarm.value, true)
  assert.match(e['@context'][0], /ngsi-ld-core-context/)
})

test('NGSI-LD: cảm biến chưa có vị trí hay số đo thì không bịa GeoProperty và observedAt', () => {
  const e = toEntity('orgb', { ...S, lat: null, lon: null, last_value: null, last_at: null, alarm: false })
  assert.equal(e.location, undefined)
  assert.equal(e.value.observedAt, undefined)
  assert.equal(e.value.value, null)
})

const DEVICE = { id: 'urn:ngsi-ld:Device:default:lanh_2', type: 'Device', name: { type: 'Property', value: 'Tủ lạnh 2' }, threshold: { type: 'Property', value: 8, unitCode: '°C' }, direction: { type: 'Property', value: 'above' }, repairApp: { type: 'Property', value: 'sua_chua' }, location: { type: 'GeoProperty', value: { type: 'Point', coordinates: [106.7, 10.8] } } }

test('NGSI-LD ghi: thực thể Device chuyển thành dữ liệu đăng ký cảm biến, vị trí đảo lại thành lat/lon', () => {
  assert.deepEqual(fromEntity('default', DEVICE), { key: 'lanh_2', name: 'Tủ lạnh 2', unit: '°C', threshold: 8, direction: 'above', repair_app: 'sua_chua', lon: 106.7, lat: 10.8 })
})

test('NGSI-LD ghi (nghịch): sai kiểu, id không phải URN, tạo cho tổ chức khác, vị trí sai dạng đều bị từ chối', () => {
  const status = (fn) => { try { fn(); return 0 } catch (e) { return e.status } }
  assert.equal(status(() => fromEntity('default', { ...DEVICE, type: 'Building' })), 400)
  assert.equal(status(() => fromEntity('default', { ...DEVICE, id: 'lanh_2' })), 400)
  assert.equal(status(() => fromEntity('orgb', DEVICE)), 403)
  assert.equal(status(() => fromEntity('default', { ...DEVICE, location: { type: 'GeoProperty', value: { type: 'Point', coordinates: [1] } } })), 400)
  assert.equal(status(() => fromEntity('default', [])), 400)
})

test('NGSI-LD q: so sánh số và đúng/sai, ";" là "và"; thiếu số đo thì không thỏa', () => {
  const e = (value, alarm) => ({ value: { value }, threshold: { value: 8 }, alarm: { value: alarm } })
  assert.equal(parseQ('value>8')(e(9, true)), true)
  assert.equal(parseQ('value>8')(e(8, false)), false)
  assert.equal(parseQ('value>=8;value<30')(e(30, true)), false)
  assert.equal(parseQ('alarm==true')(e(9, true)), true)
  assert.equal(parseQ('value>8')(e(null, false)), false)
  assert.equal(parseQ(undefined)(e(null, false)), true)
})

test('NGSI-LD q (nghịch): cú pháp lạ, thuộc tính lạ, so sánh lớn hơn với đúng/sai bị từ chối ngay khi đăng ký', () => {
  for (const q of ['value>abc', 'name==x', 'alarm>true', 'value>8 OR 1=1', 'x'.repeat(201)]) assert.throws(() => parseQ(q), { status: 400 }, q)
})

test('NGSI-LD endpoint: chỉ máy:cổng trong NGSI_NOTIFY_ALLOW; danh sách rỗng là cấm hết; cấm tài khoản trong URL và giao thức lạ', () => {
  const allow = allowList('ngsi-sink:4000, partner.example')
  assert.equal(checkEndpoint('http://ngsi-sink:4000/notify', allow), 'http://ngsi-sink:4000/notify')
  assert.equal(checkEndpoint('https://partner.example/hook', allow), 'https://partner.example/hook')
  for (const uri of ['http://ngsi-sink:4001/', 'http://postgres:5432/', 'http://partner.example:8080/', 'http://u:p@ngsi-sink:4000/', 'file:///etc/passwd', 'không phải url']) assert.throws(() => checkEndpoint(uri, allow), { status: 400 }, uri)
  assert.throws(() => checkEndpoint('http://ngsi-sink:4000/', allowList('')), { status: 400 })
})

test('NGSI-LD gửi thông báo: thân Notification đúng chuẩn; mã khác 2xx (kể cả chuyển hướng 3xx) và lỗi mạng trả lý do thay vì ném', async () => {
  let seen
  const ok = await deliver({ id: 'urn:ngsi-ld:Subscription:a', endpoint: 'http://x/' }, toEntity('default', S), async (url, body, headers) => { seen = { url, body, headers }; return 204 })
  assert.equal(ok, null)
  const body = JSON.parse(seen.body)
  assert.equal(body.type, 'Notification')
  assert.equal(body.subscriptionId, 'urn:ngsi-ld:Subscription:a')
  assert.equal(body.data[0].id, 'urn:ngsi-ld:Device:default:lanh_1')
  assert.equal(body.data[0]['@context'], undefined)
  assert.match(seen.headers.link, /ngsi-ld-core-context/)
  assert.equal(await deliver({ id: 'a', endpoint: 'http://x/' }, toEntity('default', S), async () => 302), 'HTTP 302')
  assert.match(await deliver({ id: 'a', endpoint: 'http://x/' }, toEntity('default', S), async () => { throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) }), /ECONNREFUSED/)
})

test('NGSI-LD chống SSRF: dải nội bộ, link-local, metadata đám mây và IPv6 nội bộ bị chặn; địa chỉ công khai thì không', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', 'fe80::abcd', 'fc00::1', 'fdff::1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '64:ff9b::7f00:1', '64:ff9b:1::1', '2002:7f00:1::', '2002:a9fe:a9fe::', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', 'không phải ip']) assert.equal(blockedIp(ip), true, ip)
  for (const ip of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888', '::ffff:8.8.8.8', '2606:4700::1111']) assert.equal(blockedIp(ip), false, ip)
})

// Bộ phân giải DNS giả: trả các địa chỉ cho trước, để thử tên miền trỏ vào mạng nội bộ mà không cần DNS thật.
const fakeDns = (map) => (host, _o, cb) => (map[host] ? cb(null, map[host].map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))) : cb(Object.assign(new Error('không có'), { code: 'ENOTFOUND' })))

test('NGSI-LD chống SSRF (nghịch): tên trỏ vào metadata, tên trả lẫn địa chỉ công khai và nội bộ (DNS rebinding), IP nội bộ viết thẳng đều bị từ chối', async () => {
  const dns = fakeDns({ 'meta.example': ['169.254.169.254'], 'rebind.example': ['93.184.216.34', '10.0.0.7'], 'pub.example': ['93.184.216.34'] })
  const look = (host, privateHosts = new Set()) => new Promise((ok) => safeLookup(privateHosts, dns)(host, { all: true }, (err, addrs) => ok(err ? err.code : addrs.map((a) => a.address))))
  assert.equal(await look('meta.example'), 'EBLOCKED')
  assert.equal(await look('rebind.example'), 'EBLOCKED')
  assert.deepEqual(await look('pub.example'), ['93.184.216.34'])
  assert.deepEqual(await look('meta.example', new Set(['meta.example'])), ['169.254.169.254'], 'chỉ tên ghi rõ trong NGSI_NOTIFY_PRIVATE mới được trỏ vào nội bộ')
  for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://127.0.0.1:5432/', 'http://[::1]:8080/']) await assert.rejects(postJson(url, '{}', {}, { privateHosts: new Set() }), { code: 'EBLOCKED' }, url)
  await assert.rejects(postJson('http://meta.example/', '{}', {}, { privateHosts: new Set(), resolve: dns }), { code: 'EBLOCKED' })
})

test('NGSI-LD gửi thật qua HTTP: máy nội bộ được phép thì nhận được; trả 302 thì không đi theo chuyển hướng', async () => {
  const hits = []
  const srv = createServer((req, res) => { hits.push(req.url); if (req.url === '/move') res.writeHead(302, { location: 'http://169.254.169.254/' }).end(); else res.writeHead(204).end() })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  const base = `http://localhost:${srv.address().port}`
  try {
    const opts = { privateHosts: new Set(['localhost']), resolve: fakeDns({ localhost: ['127.0.0.1'] }) }
    assert.equal(await postJson(`${base}/notify`, '{}', { 'content-type': 'application/json' }, opts), 204)
    assert.equal(await postJson(`${base}/move`, '{}', {}, opts), 302)
    assert.deepEqual(hits, ['/notify', '/move'])
    await assert.rejects(postJson(`${base}/notify`, '{}', {}, { ...opts, privateHosts: new Set() }), { code: 'EBLOCKED' })
  } finally { srv.close() }
})

test('decodePath: % sai trả 400, % đúng giải mã bình thường', () => {
  assert.equal(decodePath('urn%3Angsi-ld%3AX'), 'urn:ngsi-ld:X')
  assert.throws(() => decodePath('%E0%A4%A'), (e) => e.status === 400)
})

test('handleNgsi trả 400 cho đường dẫn mã hóa sai', async () => {
  const claims = Buffer.from(JSON.stringify({ sub: 'u1', realm_access: { roles: ['director'] } })).toString('base64url')
  const req = { method: 'GET', url: '/ngsi-ld/v1/entities/%E0%A4%A', headers: { authorization: `Bearer a.${claims}.c`, 'x-hasura-role': 'director' } }
  let status
  const res = { writeHead(s) { status = s; return this }, end() {} }
  await handleNgsi(req, res)
  assert.equal(status, 400)
})

test('insertSubscriptionSql: khóa theo tổ chức và chèn có điều kiện đếm trong cùng giao dịch', () => {
  const q = insertSubscriptionSql({ id: 'urn:ngsi-ld:Subscription:a', org: "o'rg", entity: null, watched: ['value'], q: null, endpoint: 'http://x/', throttling: null, owner: 'u1', max: 50 })
  assert.match(q, /^SELECT pg_advisory_xact_lock\(hashtext\('ngsi_sub:o''rg'\)\);\nINSERT INTO ngsi_subscription/)
  assert.match(q, /WHERE \(SELECT count\(\*\) FROM ngsi_subscription WHERE org_id = 'o''rg'\) < 50\nRETURNING id$/)
  assert.match(q, /NULL, '\{value\}'::text\[\]/)
})

test('claimNotifySql: giữ chỗ nguyên tử, chỉ cập nhật khi hết giãn cách và trả id', () => {
  const q = claimNotifySql("urn:ngsi-ld:Subscription:x'y")
  assert.match(q, /^UPDATE ngsi_subscription SET last_notification = now\(\) WHERE id = 'urn:ngsi-ld:Subscription:x''y'/)
  assert.match(q, /last_notification < now\(\) - make_interval\(secs => throttling\)/)
  assert.match(q, /RETURNING id$/)
})
