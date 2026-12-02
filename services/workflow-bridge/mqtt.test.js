// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect } from 'node:net'
import { startMqtt, connectPacket, publishPacket, packet, parsePacket, parseConnect } from './mqtt.js'

/** Thiết bị giả: gửi gói, gom gói trả về, biết khi kết nối bị đóng. */
function device(port) {
  const sock = connect(port, '127.0.0.1')
  const got = []
  let buf = Buffer.alloc(0)
  const closed = new Promise((ok) => sock.on('close', ok))
  sock.on('data', (c) => { buf = Buffer.concat([buf, c]); for (let p; (p = parsePacket(buf));) { buf = buf.subarray(p.size); got.push(p) } })
  return { send: (b) => sock.write(b), got, closed, end: () => sock.destroy() }
}
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 20)); assert.ok(fn()) }

test('MQTT: CONNECT có token, PUBLISH QoS 1 được chuyển tới bridge rồi mới PUBACK; PINGREQ, SUBSCRIBE bị từ chối', async () => {
  const calls = []
  const srv = await startMqtt(0, async (key, token, payload) => { calls.push({ key, token, body: payload.toString() }); return 200 })
  const d = device(srv.address().port)
  d.send(connectPacket('may-bom-1', 'tok-123'))
  await until(() => d.got.length === 1)
  assert.deepEqual([d.got[0].type, [...d.got[0].body]], [2, [0, 0]], 'CONNACK chấp nhận')
  d.send(publishPacket('telemetry/bom_1', '{"value":31.5}', 1, 7))
  d.send(publishPacket('telemetry/bom_1', '[{"value":1},{"value":2}]', 0))
  await until(() => calls.length === 2 && d.got.length === 2)
  assert.deepEqual(calls[0], { key: 'bom_1', token: 'tok-123', body: '{"value":31.5}' })
  assert.deepEqual([d.got[1].type, [...d.got[1].body]], [4, [0, 7]], 'PUBACK đúng mã gói')
  d.send(packet(12, 0))
  await until(() => d.got.some((p) => p.type === 13))
  d.send(packet(8, 2, Buffer.concat([Buffer.from([0, 9, 0, 3]), Buffer.from('a/b'), Buffer.from([0])])))
  await until(() => d.got.some((p) => p.type === 9))
  assert.deepEqual([...d.got.find((p) => p.type === 9).body], [0, 9, 0x80])
  d.end()
  srv.close()
})

test('MQTT: bridge từ chối token thì đóng kết nối, không PUBACK; chủ đề lạ, thiếu token, sai phiên bản đều bị chặn', async () => {
  const srv = await startMqtt(0, async () => 401)
  const port = srv.address().port
  const a = device(port)
  a.send(connectPacket('x', 'sai'))
  a.send(publishPacket('telemetry/bom_1', '{"value":1}', 1, 1))
  await a.closed
  assert.ok(!a.got.some((p) => p.type === 4))
  const b = device(port)
  b.send(connectPacket('x', 'tok'))
  b.send(publishPacket('khac/bom_1', '{}'))
  await b.closed
  const c = device(port)
  c.send(connectPacket('x'))
  await c.closed
  assert.deepEqual([...c.got[0].body], [0, 4], 'thiếu mật khẩu: CONNACK 4')
  const d = device(port)
  d.send(publishPacket('telemetry/bom_1', '{}'))
  await d.closed
  assert.equal(d.got.length, 0, 'gói đầu phải là CONNECT')
  srv.close()
})

test('MQTT: mã hóa độ dài biến đổi, tách gói theo từng phần, đọc CONNECT', () => {
  const big = packet(3, 0, Buffer.alloc(200))
  assert.deepEqual([...big.subarray(1, 3)], [200 % 128 | 0x80, 1])
  assert.equal(parsePacket(big.subarray(0, 50)), null)
  assert.equal(parsePacket(big).body.length, 200)
  assert.throws(() => parsePacket(Buffer.from([0x30, 0xff, 0xff, 0xff, 0x7f])), /quá lớn/)
  const c = parseConnect(parsePacket(connectPacket('id', 'p', 30)).body)
  assert.deepEqual([c.proto, c.level, c.keepAlive, c.clientId, c.password], ['MQTT', 4, 30, 'id', 'p'])
})
