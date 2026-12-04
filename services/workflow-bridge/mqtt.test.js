// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import mqtt from 'mqtt'
import { startMqtt } from './mqtt.js'

const opts = (password) => ({ protocolVersion: 4, reconnectPeriod: 0, connectTimeout: 3000, clientId: `t-${Math.random()}`, username: 'thiet-bi', password })
const connect = (port, password) => mqtt.connectAsync(`mqtt://127.0.0.1:${port}`, opts(password))
const closed = (c) => new Promise((ok) => c.once('close', ok))

test('MQTT: CONNECT có token, PUBLISH QoS 1 được chuyển tới bridge rồi mới PUBACK; SUBSCRIBE bị từ chối', async () => {
  const calls = []
  const srv = await startMqtt(0, async (key, token, payload) => { calls.push({ key, token, body: payload.toString() }); return 200 })
  const c = await connect(srv.address().port, 'tok-123')
  await c.publishAsync('telemetry/bom_1', '{"value":31.5}', { qos: 1 })
  assert.deepEqual(calls[0], { key: 'bom_1', token: 'tok-123', body: '{"value":31.5}' }, 'PUBACK chỉ tới sau khi bridge ghi')
  await c.publishAsync('telemetry/bom_1', '[{"value":1},{"value":2}]', { qos: 0 })
  for (let i = 0; i < 50 && calls.length < 2; i++) await new Promise((ok) => setTimeout(ok, 20))
  assert.equal(calls.length, 2)
  await assert.rejects(c.subscribeAsync('a/b'), (err) => err.packet?.granted?.[0] === 128, 'SUBACK 0x80')
  await c.endAsync()
  await new Promise((ok) => srv.close(ok))
})

test('MQTT: bridge từ chối token thì đóng kết nối, không PUBACK; chủ đề lạ, thiếu token đều bị chặn', async () => {
  const srv = await startMqtt(0, async () => 401)
  const port = srv.address().port
  const a = await connect(port, 'sai')
  const aClosed = closed(a)
  let acked = false
  a.publish('telemetry/bom_1', '{"value":1}', { qos: 1 }, (err) => { if (!err) acked = true })
  await aClosed
  assert.equal(acked, false)
  a.end(true)
  const ok = await startMqtt(0, async () => 200)
  const b = await connect(ok.address().port, 'tok')
  const bClosed = closed(b)
  b.publish('khac/bom_1', '{}')
  await bClosed
  b.end(true)
  await assert.rejects(connect(port), /Not authorized|Bad username or password|identifier|refused/i, 'thiếu mật khẩu: CONNACK từ chối')
  await Promise.all([new Promise((r) => srv.close(r)), new Promise((r) => ok.close(r))])
})
