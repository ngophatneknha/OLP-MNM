// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import mqtt from 'mqtt'
import { startMqtt } from './mqtt.js'

// Tên người dùng là mã cảm biến, mật khẩu là token thiết bị; check giả: chỉ (bom_1, tok-123) hợp lệ.
const opts = (password, extra = {}) => ({ protocolVersion: 4, reconnectPeriod: 0, connectTimeout: 3000, clientId: `t-${Math.random()}`, username: 'bom_1', password, ...extra })
const connect = (port, password, extra) => mqtt.connectAsync(`mqtt://127.0.0.1:${port}`, opts(password, extra))
const closed = (c) => new Promise((ok) => c.once('close', ok))
const refused = (code) => (err) => err.code === code
const spies = () => {
  const s = { sent: [], checked: [] }
  s.send = async (key, token, payload) => { s.sent.push({ key, token, body: payload.toString() }); return 200 }
  s.check = async (key, token) => { s.checked.push({ key, token }); return key === 'bom_1' && token === 'tok-123' ? 204 : 401 }
  return s
}
/** Kết nối không bao giờ thành công (bị cắt hoặc CONNACK lỗi) và đóng lại. */
const neverConnects = (port, extra) => new Promise((ok) => {
  const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, opts('tok-123', extra))
  let connected = false
  c.on('connect', () => { connected = true })
  c.on('error', () => {})
  c.once('close', () => { c.end(true); ok(!connected) })
})
const stop = (srv) => new Promise((ok) => srv.close(ok))

test('MQTT: CONNECT kiểm token, PUBLISH QoS 1 được chuyển tới bridge rồi mới PUBACK; SUBSCRIBE bị từ chối', async () => {
  const s = spies()
  const srv = await startMqtt(0, s.send, s.check)
  const c = await connect(srv.address().port, 'tok-123')
  assert.deepEqual(s.checked, [{ key: 'bom_1', token: 'tok-123' }], 'token được kiểm ngay lúc CONNECT')
  await c.publishAsync('telemetry/bom_1', '{"value":31.5}', { qos: 1 })
  assert.deepEqual(s.sent[0], { key: 'bom_1', token: 'tok-123', body: '{"value":31.5}' }, 'PUBACK chỉ tới sau khi bridge ghi')
  await c.publishAsync('telemetry/bom_1', '[{"value":1},{"value":2}]', { qos: 0 })
  for (let i = 0; i < 50 && s.sent.length < 2; i++) await new Promise((ok) => setTimeout(ok, 20))
  assert.equal(s.sent.length, 2)
  await assert.rejects(c.subscribeAsync('a/b'), (err) => err.packet?.granted?.[0] === 128, 'SUBACK 0x80')
  await c.endAsync()
  await stop(srv)
})

test('MQTT (nghịch): token sai bị từ chối ngay ở CONNACK, không có lời gọi nào của PUBLISH tới bridge', async () => {
  const s = spies()
  const srv = await startMqtt(0, s.send, s.check)
  const port = srv.address().port
  await assert.rejects(connect(port, 'sai'), refused(4))
  await assert.rejects(connect(port, 'tok-123', { username: 'cam_bien_la' }), refused(4), 'mã cảm biến không khớp token')
  await assert.rejects(connect(port), refused(4), 'thiếu mật khẩu')
  await assert.rejects(connect(port, 'tok-123', { username: "x'; drop--" }), refused(4), 'tên người dùng không phải mã cảm biến')
  assert.deepEqual(s.sent, [])
  assert.equal(s.checked.length, 2, 'thiếu mật khẩu hay tên lạ không cần hỏi bridge')
  await stop(srv)
})

test('MQTT (nghịch): thiết bị chỉ được gửi vào chủ đề của đúng mã cảm biến của mình; chủ đề lạ bị đóng kết nối', async () => {
  const s = spies()
  const srv = await startMqtt(0, s.send, s.check)
  const a = await connect(srv.address().port, 'tok-123')
  const aClosed = closed(a)
  a.publish('telemetry/lanh_2', '{"value":1}', { qos: 1 })
  await aClosed
  const b = await connect(srv.address().port, 'tok-123')
  const bClosed = closed(b)
  b.publish('khac/bom_1', '{}')
  await bClosed
  assert.deepEqual(s.sent, [])
  a.end(true); b.end(true)
  await stop(srv)
})

test('MQTT: bridge từ chối PUBLISH (dữ liệu sai) thì đóng kết nối, không PUBACK', async () => {
  const srv = await startMqtt(0, async () => 400, async () => 204)
  const c = await connect(srv.address().port, 'tok-123')
  const cClosed = closed(c)
  let acked = false
  c.publish('telemetry/bom_1', '{"value":"x"}', { qos: 1 }, (err) => { if (!err) acked = true })
  await cClosed
  assert.equal(acked, false)
  c.end(true)
  await stop(srv)
})

test('MQTT (nghịch): một IP sai token quá nhiều lần thì bị từ chối mà không hỏi bridge nữa', async () => {
  const s = spies()
  const srv = await startMqtt(0, s.send, s.check)
  const port = srv.address().port
  for (let i = 0; i < 10; i++) await assert.rejects(connect(port, 'sai'), refused(4))
  const before = s.checked.length
  await assert.rejects(connect(port, 'tok-123'), refused(5), 'ngay cả token đúng cũng bị chặn trong lúc IP bị khóa')
  assert.equal(s.checked.length, before)
  await stop(srv)
})

test('MQTT (nghịch): quá MQTT_MAX_PER_IP kết nối thì bị cắt; keepalive 0 hoặc quá lớn bị từ chối', async () => {
  const s = spies()
  const srv = await startMqtt(0, s.send, s.check, { maxPerIp: 2, keepaliveMax: 60 })
  const port = srv.address().port
  assert.ok(await neverConnects(port, { keepalive: 0 }), 'keepalive 0 giữ kết nối mãi: bị từ chối')
  assert.ok(await neverConnects(port, { keepalive: 3600 }), 'keepalive quá lớn bị từ chối')
  const a = await connect(port, 'tok-123', { keepalive: 30 })
  const b = await connect(port, 'tok-123', { keepalive: 30 })
  assert.ok(await neverConnects(port, { keepalive: 30 }), 'kết nối thứ 3 cùng IP bị cắt')
  a.end(true); b.end(true)
  await stop(srv)
})
