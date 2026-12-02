// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cổng MQTT cho thiết bị (profile mqtt ở docker-compose.optional.yml): thiết bị OT nói MQTT 3.1.1 thay vì HTTP.
//   - CONNECT: mật khẩu là token thiết bị của cảm biến (cấp khi đăng ký ở POST /sensors); tên người dùng tùy ý.
//   - PUBLISH lên chủ đề telemetry/<mã cảm biến>, nội dung giống thân POST /telemetry/<mã> ({"value": 31.5} hoặc một mảng).
//   - QoS 0 và 1; QoS 1 chỉ được xác nhận (PUBACK) sau khi bridge đã ghi số đo, nên thiết bị biết chắc tin đã vào hệ thống.
// Cổng chỉ dịch giao thức: mỗi tin được chuyển thành POST /telemetry/<mã> tới workflow-bridge (mạng nội bộ) kèm token,
// nên xác thực, kiểm dữ liệu, mở hồ sơ sửa chữa, thông báo thời gian thực và thuê bao NGSI-LD giống hệt đường HTTP.
// Token sai, dữ liệu sai hay chủ đề lạ thì đóng kết nối (MQTT 3.1.1 không có mã lỗi cho PUBLISH).
// Viết bằng node:net, không phụ thuộc thư viện ngoài, không cần máy chủ MQTT (broker) riêng.
// shortcut: thiết bị chỉ gửi lên (SUBSCRIBE bị từ chối, không QoS 2, không giữ tin retained/will), chưa có TLS (đặt sau
// proxy TCP có TLS như Caddy layer4 hoặc stunnel khi đưa ra Internet); OPC UA chưa làm.
import { createServer } from 'node:net'
import { pathToFileURL } from 'node:url'

const { BRIDGE_URL = 'http://workflow-bridge:3000', MQTT_PORT = '1883' } = process.env
const MAX_PACKET = 256 * 1024
const MAX_CLIENTS = 1000
const CONNECT_MS = 10_000
const RATE_PER_MIN = 600 // giống giới hạn của tuyến /telemetry ở cổng API
const TOPIC = /^telemetry\/([a-z][a-z0-9_]{1,30})$/

/** Gói MQTT: byte đầu (loại << 4 | cờ), độ dài còn lại (mã hóa biến đổi 7 bit), thân. */
export function packet(type, flags, body = Buffer.alloc(0)) {
  const len = []
  let n = body.length
  do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; len.push(b) } while (n)
  return Buffer.concat([Buffer.from([(type << 4) | flags, ...len]), body])
}
const str = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 0xff]), b]) }

/** Gói CONNECT (MQTT 3.1.1, clean session) và PUBLISH; dùng cho kiểm thử và mô phỏng thiết bị. */
export const connectPacket = (clientId, password, keepAlive = 60) => packet(1, 0, Buffer.concat([
  str('MQTT'), Buffer.from([4, password === undefined ? 0x02 : 0xc2, keepAlive >> 8, keepAlive & 0xff]), str(clientId),
  ...(password === undefined ? [] : [str(clientId), str(password)]),
]))
export const publishPacket = (topic, payload, qos = 0, id = 1) => packet(3, qos << 1, Buffer.concat([str(topic), qos ? Buffer.from([id >> 8, id & 0xff]) : Buffer.alloc(0), Buffer.from(payload)]))

/** Tách một gói khỏi bộ đệm: { type, flags, body, size }, null khi chưa đủ byte; gói quá lớn thì ném. */
export function parsePacket(buf) {
  let len = 0
  let i = 1
  for (let mul = 1; ; mul *= 128, i++) {
    if (i > 4) throw new Error('độ dài gói sai')
    if (buf.length <= i) return null
    len += (buf[i] & 0x7f) * mul
    if (!(buf[i] & 0x80)) break
  }
  if (len > MAX_PACKET) throw new Error('gói quá lớn')
  if (buf.length < i + 1 + len) return null
  return { type: buf[0] >> 4, flags: buf[0] & 0x0f, body: buf.subarray(i + 1, i + 1 + len), size: i + 1 + len }
}

function readStr(body, off) {
  const n = body.readUInt16BE(off)
  return [body.subarray(off + 2, off + 2 + n).toString(), off + 2 + n]
}

/** Đọc thân CONNECT: phiên bản giao thức, keep-alive, mật khẩu (bỏ qua will nếu có). */
export function parseConnect(body) {
  let [proto, off] = readStr(body, 0)
  const level = body[off]
  const flags = body[off + 1]
  const keepAlive = body.readUInt16BE(off + 2)
  off += 4
  let clientId
  ;[clientId, off] = readStr(body, off)
  if (flags & 0x04) { off = readStr(body, off)[1]; off = readStr(body, off)[1] } // will topic, will message: không dùng
  let username
  let password
  if (flags & 0x80) [username, off] = readStr(body, off)
  if (flags & 0x40) [password, off] = readStr(body, off)
  return { proto, level, keepAlive, clientId, username, password }
}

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

export function startMqtt(port = Number(MQTT_PORT), send = forward) {
  let count = 0
  const server = createServer((sock) => {
    if (count >= MAX_CLIENTS) return sock.destroy()
    count++
    sock.setNoDelay(true)
    let buf = Buffer.alloc(0)
    let session = null // { password, keepAlive }
    let chain = Promise.resolve() // tin của một kết nối được xử lý tuần tự, giữ đúng thứ tự số đo và PUBACK
    let window = { start: Date.now(), n: 0 }
    let idle = setTimeout(() => sock.destroy(), CONNECT_MS)
    const touch = () => {
      clearTimeout(idle)
      if (session?.keepAlive) idle = setTimeout(() => sock.destroy(), session.keepAlive * 1500) // 1,5 lần keep-alive theo chuẩn
    }
    const fail = (why) => { if (why) console.error(`MQTT ${sock.remoteAddress}: ${why}`); sock.destroy() }
    sock.on('error', () => {})
    sock.on('close', () => { count--; clearTimeout(idle) })
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (buf.length > MAX_PACKET + 5) return fail('gói quá lớn')
      try {
        for (let p; (p = parsePacket(buf));) {
          buf = buf.subarray(p.size)
          touch()
          if (!session) {
            if (p.type !== 1) return fail('gói đầu tiên phải là CONNECT')
            const c = parseConnect(p.body)
            if (c.proto !== 'MQTT' || c.level !== 4) { sock.end(packet(2, 0, Buffer.from([0, 1]))); return } // chỉ nhận MQTT 3.1.1
            if (!c.password) { sock.end(packet(2, 0, Buffer.from([0, 4]))); return } // thiếu token thiết bị
            session = { password: c.password, keepAlive: c.keepAlive }
            touch()
            sock.write(packet(2, 0, Buffer.from([0, 0])))
            continue
          }
          if (p.type === 3) {
            const qos = (p.flags >> 1) & 3
            if (qos > 1) return fail('chưa hỗ trợ QoS 2')
            const [topic, off] = readStr(p.body, 0)
            const id = qos ? p.body.readUInt16BE(off) : 0
            const payload = p.body.subarray(off + (qos ? 2 : 0))
            const m = topic.match(TOPIC)
            if (!m) return fail(`chủ đề không nhận: ${topic.slice(0, 60)}`)
            if (Date.now() - window.start > 60_000) window = { start: Date.now(), n: 0 }
            if (++window.n > RATE_PER_MIN) return fail('gửi quá nhanh')
            chain = chain.then(async () => {
              if (sock.destroyed) return
              const status = await send(m[1], session.password, payload)
              if (status >= 300) return fail(`bridge trả ${status} cho cảm biến ${m[1]}`)
              if (qos) sock.write(packet(4, 0, Buffer.from([id >> 8, id & 0xff])))
            }).catch((err) => fail(err.message))
          } else if (p.type === 8) {
            // Thiết bị chỉ gửi lên: từ chối mọi chủ đề đăng ký (mã 0x80 cho từng chủ đề).
            let off = 2
            const codes = []
            while (off < p.body.length) { off = readStr(p.body, off)[1] + 1; codes.push(0x80) }
            sock.write(packet(9, 0, Buffer.concat([p.body.subarray(0, 2), Buffer.from(codes)])))
          } else if (p.type === 12) {
            sock.write(packet(13, 0))
          } else if (p.type === 14) {
            return sock.end()
          } else {
            return fail(`gói loại ${p.type} không được nhận`)
          }
        }
      } catch (err) { fail(err.message) }
    })
  })
  return new Promise((ok) => server.listen(port, () => ok(server)))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  startMqtt().then((s) => console.log(`Cổng MQTT lắng nghe cổng ${s.address().port}, chuyển tin tới ${BRIDGE_URL}`))
}
