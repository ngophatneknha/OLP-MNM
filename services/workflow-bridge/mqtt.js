// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cổng MQTT cho thiết bị (profile mqtt ở docker-compose.optional.yml): thiết bị OT nói MQTT 3.1.1 thay vì HTTP.
// Máy chủ MQTT là Aedes (MIT); tệp này chỉ cài các bước kiểm của Aedes:
//   - CONNECT: mật khẩu là token thiết bị của cảm biến (cấp khi đăng ký ở POST /sensors); tên người dùng tùy ý.
//   - PUBLISH lên chủ đề telemetry/<mã cảm biến>, nội dung giống thân POST /telemetry/<mã> ({"value": 31.5} hoặc một mảng).
//   - QoS 0 và 1; QoS 1 chỉ được xác nhận (PUBACK) sau khi bridge đã ghi số đo, nên thiết bị biết chắc tin đã vào hệ thống.
// Mỗi tin được chuyển thành POST /telemetry/<mã> tới workflow-bridge (mạng nội bộ) kèm token, nên xác thực, kiểm dữ liệu,
// mở hồ sơ sửa chữa, thông báo thời gian thực và thuê bao NGSI-LD giống hệt đường HTTP.
// Token sai, dữ liệu sai hay chủ đề lạ thì đóng kết nối (MQTT 3.1.1 không có mã lỗi cho PUBLISH).
// shortcut: thiết bị chỉ gửi lên (SUBSCRIBE bị từ chối, không QoS 2), chưa có TLS (đặt sau proxy TCP có TLS như Caddy layer4
// hoặc stunnel khi đưa ra Internet); OPC UA chưa làm.
import { createServer } from 'node:net'
import { pathToFileURL } from 'node:url'
import { Aedes } from 'aedes'

const { BRIDGE_URL = 'http://workflow-bridge:3000', MQTT_PORT = '1883' } = process.env
const MAX_CLIENTS = 1000
const CONNECT_MS = 10_000
const RATE_PER_MIN = 600 // giống giới hạn của tuyến /telemetry ở cổng API
const TOPIC = /^telemetry\/([a-z][a-z0-9_]{1,30})$/

/** Chuyển một tin MQTT thành POST /telemetry/<mã>; trả mã HTTP. */
async function forward(key, token, payload) {
  const res = await fetch(`${BRIDGE_URL}/telemetry/${key}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sensor-token': token },
    body: payload,
  })
  await res.text()
  return res.status
}

/** Dựng máy chủ MQTT; send thay được khi kiểm thử. Trả máy chủ TCP đã lắng nghe (close() đóng cả Aedes). */
export async function startMqtt(port = Number(MQTT_PORT), send = forward) {
  const broker = await Aedes.createBroker({ connectTimeout: CONNECT_MS, heartbeatInterval: 3_600_000 })
  const tokens = new WeakMap()
  const rate = new WeakMap()
  broker.authenticate = (client, _user, password, done) => {
    if (!password?.length) return done(Object.assign(new Error('thiếu token thiết bị'), { returnCode: 4 }), false)
    tokens.set(client, password.toString())
    done(null, true)
  }
  broker.authorizePublish = (client, packet, done) => {
    const m = packet.topic.match(TOPIC)
    if (!client || !m) return done(new Error(`chủ đề không nhận: ${packet.topic.slice(0, 60)}`))
    if (packet.qos > 1) return done(new Error('chưa hỗ trợ QoS 2'))
    if (packet.retain) return done(new Error('không giữ tin retained'))
    const now = Date.now()
    const w = rate.get(client)
    if (!w || now - w.start > 60_000) rate.set(client, { start: now, n: 1 })
    else if (++w.n > RATE_PER_MIN) return done(new Error('gửi quá nhanh'))
    send(m[1], tokens.get(client), packet.payload).then(
      (status) => done(status < 300 ? null : new Error(`bridge trả ${status} cho cảm biến ${m[1]}`)),
      (err) => done(err))
  }
  broker.authorizeSubscribe = (_client, _sub, done) => done(null, null) // thiết bị chỉ gửi lên: SUBACK 0x80
  broker.on('clientError', (client, err) => console.error(`MQTT ${client?.id ?? '?'}: ${err.message}`))
  const server = createServer(broker.handle)
  server.maxConnections = MAX_CLIENTS
  server.on('close', () => broker.close())
  await new Promise((ok) => server.listen(port, ok))
  return server
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  startMqtt().then((s) => console.log(`Cổng MQTT lắng nghe cổng ${s.address().port}, chuyển tin tới ${BRIDGE_URL}`))
}
