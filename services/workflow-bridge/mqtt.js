// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cổng MQTT cho thiết bị (profile mqtt ở docker-compose.optional.yml): thiết bị OT nói MQTT 3.1.1 thay vì HTTP.
// Máy chủ MQTT là Aedes (MIT); tệp này chỉ cài các bước kiểm của Aedes:
//   - CONNECT: tên người dùng là MÃ cảm biến, mật khẩu là token thiết bị của cảm biến (cấp khi đăng ký ở POST /sensors). Token được
//     kiểm ngay lúc CONNECT (bridge: POST /telemetry/<mã>/auth); sai thì CONNACK mã 4 (hoặc 5 khi một IP sai quá nhiều lần), không
//     gọi bridge thêm cho PUBLISH nào. Mỗi IP tối đa MQTT_MAX_PER_IP kết nối; keepalive bắt buộc, tối đa MQTT_KEEPALIVE_MAX giây.
//   - PUBLISH chỉ vào chủ đề telemetry/<mã cảm biến của chính kết nối>, nội dung giống thân POST /telemetry/<mã> ({"value": 31.5} hoặc một mảng).
//   - QoS 0 và 1; QoS 1 chỉ được xác nhận (PUBACK) sau khi bridge đã ghi số đo, nên thiết bị biết chắc tin đã vào hệ thống.
// Mỗi tin được chuyển thành POST /telemetry/<mã> tới workflow-bridge (mạng nội bộ) kèm token, nên xác thực, kiểm dữ liệu,
// mở hồ sơ sửa chữa, thông báo thời gian thực và thuê bao NGSI-LD giống hệt đường HTTP.
// Token sai, dữ liệu sai hay chủ đề lạ thì đóng kết nối (MQTT 3.1.1 không có mã lỗi cho PUBLISH).
// shortcut: thiết bị chỉ gửi lên (SUBSCRIBE bị từ chối, không QoS 2), chưa có TLS (đặt sau proxy TCP có TLS như Caddy layer4
// hoặc stunnel khi đưa ra Internet). Thiết bị nói OPC UA đi qua cổng riêng services/opcua-gateway.
import { createServer } from 'node:net'
import { pathToFileURL } from 'node:url'
import { Aedes } from 'aedes'

const { BRIDGE_URL = 'http://workflow-bridge:3000', MQTT_PORT = '1883', MQTT_MAX_PER_IP = '20', MQTT_KEEPALIVE_MAX = '300' } = process.env
const MAX_CLIENTS = 1000
const CONNECT_MS = 10_000
const AUTH_FAILS_PER_MIN = 10 // số lần CONNECT sai token của một IP trước khi bị từ chối không cần hỏi bridge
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

/** Kiểm token thiết bị lúc CONNECT bằng POST /telemetry/<mã>/auth; trả mã HTTP (204 là đúng). */
async function checkToken(key, token) {
  const res = await fetch(`${BRIDGE_URL}/telemetry/${encodeURIComponent(key)}/auth`, { method: 'POST', headers: { 'x-sensor-token': token }, signal: AbortSignal.timeout(5000) })
  await res.text()
  return res.status
}

/** Dựng máy chủ MQTT; send và check thay được khi kiểm thử. Trả máy chủ TCP đã lắng nghe (close() đóng cả Aedes). */
export async function startMqtt(port = Number(MQTT_PORT), send = forward, check = checkToken, { maxPerIp = Number(MQTT_MAX_PER_IP), keepaliveMax = Number(MQTT_KEEPALIVE_MAX) } = {}) {
  const broker = await Aedes.createBroker({ connectTimeout: CONNECT_MS, heartbeatInterval: 3_600_000, keepaliveLimit: keepaliveMax })
  const devices = new WeakMap() // kết nối -> { key, token } của thiết bị đã qua kiểm token
  const failures = new Map() // IP -> { start, n }
  const rate = new WeakMap()
  broker.authenticate = (client, user, password, done) => {
    const key = user?.toString() ?? ''
    const ip = client.conn?.remoteAddress ?? '?'
    const refuse = (code, why) => done(Object.assign(new Error(why), { returnCode: code }), false)
    if (!password?.length || !TOPIC.test(`telemetry/${key}`)) return refuse(4, 'cần tên người dùng là mã cảm biến và mật khẩu là token thiết bị')
    const now = Date.now()
    let f = failures.get(ip)
    if (!f || now - f.start > 60_000) {
      if (failures.size > 10_000) failures.clear() // bộ nhớ có hạn
      failures.set(ip, f = { start: now, n: 0 })
    }
    if (f.n >= AUTH_FAILS_PER_MIN) return refuse(5, 'sai token quá nhiều lần từ địa chỉ này')
    check(key, password.toString()).then((status) => {
      if (status >= 200 && status < 300) {
        devices.set(client, { key, token: password.toString() })
        return done(null, true)
      }
      f.n += 1
      refuse(status === 429 ? 5 : 4, 'sai mã cảm biến hoặc token thiết bị')
    }, (err) => { console.error(`MQTT kiểm token thất bại: ${err.message}`); refuse(3, 'bridge không sẵn sàng') })
  }
  broker.authorizePublish = (client, packet, done) => {
    const m = packet.topic.match(TOPIC)
    if (!client || !m) return done(new Error(`chủ đề không nhận: ${packet.topic.slice(0, 60)}`))
    const device = devices.get(client)
    if (!device || device.key !== m[1]) return done(new Error(`thiết bị không được gửi vào chủ đề ${packet.topic.slice(0, 60)}`))
    if (packet.qos > 1) return done(new Error('chưa hỗ trợ QoS 2'))
    if (packet.retain) return done(new Error('không giữ tin retained'))
    const now = Date.now()
    const w = rate.get(client)
    if (!w || now - w.start > 60_000) rate.set(client, { start: now, n: 1 })
    else if (++w.n > RATE_PER_MIN) return done(new Error('gửi quá nhanh'))
    send(device.key, device.token, packet.payload).then(
      (status) => done(status < 300 ? null : new Error(`bridge trả ${status} cho cảm biến ${m[1]}`)),
      (err) => done(err))
  }
  broker.authorizeSubscribe = (_client, _sub, done) => done(null, null) // thiết bị chỉ gửi lên: SUBACK 0x80
  broker.on('clientError', (client, err) => console.error(`MQTT ${client?.id ?? '?'}: ${err.message}`))
  // Giới hạn kết nối đồng thời theo IP (nếu đặt sau proxy TCP thì mọi thiết bị chung IP của proxy: nâng MQTT_MAX_PER_IP).
  const perIp = new Map()
  const server = createServer((sock) => {
    const ip = sock.remoteAddress ?? '?'
    const n = (perIp.get(ip) ?? 0) + 1
    if (n > maxPerIp) return sock.destroy()
    perIp.set(ip, n)
    sock.once('close', () => { if ((perIp.get(ip) ?? 1) <= 1) perIp.delete(ip); else perIp.set(ip, perIp.get(ip) - 1) })
    broker.handle(sock)
  })
  server.maxConnections = MAX_CLIENTS
  server.on('close', () => broker.close())
  await new Promise((ok) => server.listen(port, ok))
  return server
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  startMqtt().then((s) => console.log(`Cổng MQTT lắng nghe cổng ${s.address().port}, chuyển tin tới ${BRIDGE_URL}`))
}
