// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kênh thời gian thực bằng WebSocket (RFC 6455) tại /ws, song song với SSE ở /events: cùng một "nhịp" không kèm dữ liệu,
// trình duyệt nhận nhịp rồi tự tải lại bằng GraphQL với token của chính mình.
// Trình duyệt không gửi được tiêu đề Authorization khi mở WebSocket, nên cổng API không xác thực được ở bước bắt tay:
// tin đầu tiên phải là {"token": "<access token Keycloak>"} trong 5 giây; bridge tự kiểm chữ ký RS256 bằng khóa công khai
// (JWKS) của realm dxlab và hạn dùng. Token không nằm trên URL nên không lọt vào nhật ký truy cập.
// Máy chủ WebSocket tối giản viết bằng node:http/node:crypto để bridge vẫn không phụ thuộc thư viện ngoài.
// shortcut: chỉ nhận khung chữ ngắn (tối đa 16 KB, không phân mảnh) từ trình duyệt; đủ cho tin xác thực, không dùng làm kênh dữ liệu.
import { createHash, createPublicKey, verify } from 'node:crypto'

const KC = process.env.KEYCLOAK_INTERNAL_URL ?? 'http://keycloak:8080'
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_CLIENTS = 500
const MAX_FRAME = 16 * 1024
const AUTH_MS = 5000
const PING_MS = 15_000
const clients = new Set()
let beat

/** Khung từ máy chủ (không che): FIN + opcode, độ dài, dữ liệu. */
export function frame(opcode, data = Buffer.alloc(0)) {
  const body = Buffer.from(data)
  const head = body.length < 126 ? Buffer.from([0x80 | opcode, body.length])
    : Buffer.from([0x80 | opcode, 126, body.length >> 8, body.length & 0xff])
  return Buffer.concat([head, body])
}

/** Tách một khung từ trình duyệt (bắt buộc che). Trả { opcode, fin, data, size } hoặc null khi chưa đủ byte; khung sai thì ném. */
export function parseFrame(buf) {
  if (buf.length < 2) return null
  const fin = (buf[0] & 0x80) !== 0
  const opcode = buf[0] & 0x0f
  if (!(buf[1] & 0x80)) throw new Error('khung từ trình duyệt phải được che (mask)')
  let len = buf[1] & 0x7f
  let off = 2
  if (len === 127) throw new Error('khung quá lớn')
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4 }
  if (len > MAX_FRAME) throw new Error('khung quá lớn')
  if (buf.length < off + 4 + len) return null
  const mask = buf.subarray(off, off + 4)
  const data = Buffer.from(buf.subarray(off + 4, off + 4 + len))
  for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4]
  return { fin, opcode, data, size: off + 4 + len }
}

let jwks = null
async function keyFor(kid) {
  if (!jwks?.has(kid)) {
    // Khóa chưa biết (lần đầu, hoặc Keycloak vừa xoay khóa) thì tải lại JWKS.
    const res = await fetch(`${KC}/realms/dxlab/protocol/openid-connect/certs`)
    if (!res.ok) throw new Error(`JWKS: ${res.status}`)
    jwks = new Map((await res.json()).keys.filter((k) => k.kty === 'RSA').map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]))
  }
  return jwks.get(kid)
}

/** Kiểm access token Keycloak: RS256, đúng khóa của realm dxlab, còn hạn. Trả claims; sai thì ném. */
export async function verifyToken(token) {
  const parts = String(token ?? '').split('.')
  if (parts.length !== 3) throw new Error('token sai dạng')
  const [h, p, s] = parts
  const header = JSON.parse(Buffer.from(h, 'base64url'))
  if (header.alg !== 'RS256') throw new Error('thuật toán ký không được nhận')
  const key = await keyFor(header.kid)
  if (!key || !verify('sha256', Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'))) throw new Error('chữ ký token sai')
  const claims = JSON.parse(Buffer.from(p, 'base64url'))
  if (!(claims.exp * 1000 > Date.now())) throw new Error('token hết hạn')
  if (!String(claims.iss ?? '').endsWith('/realms/dxlab')) throw new Error('token không thuộc realm dxlab')
  return claims
}

/** Báo mọi kết nối WebSocket đã xác thực rằng có dữ liệu mới. */
export function broadcast() {
  const tick = frame(0x1, 'tick')
  for (const sock of clients) sock.write(tick)
}
export const socketCount = () => clients.size

/** Gắn WebSocket vào máy chủ HTTP: mọi yêu cầu nâng cấp (upgrade) tới /ws. verify thay được khi kiểm thử. */
export function attachSocket(server, { verify: check = verifyToken } = {}) {
  server.on('upgrade', (req, sock) => {
    sock.on('error', () => {})
    const key = req.headers['sec-websocket-key']
    if (new URL(req.url, 'http://x').pathname !== '/ws' || req.headers.upgrade?.toLowerCase() !== 'websocket' || !key || req.headers['sec-websocket-version'] !== '13') {
      return sock.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n')
    }
    if (clients.size >= MAX_CLIENTS) return sock.end('HTTP/1.1 503 Service Unavailable\r\nretry-after: 10\r\nconnection: close\r\n\r\n')
    const accept = createHash('sha1').update(key + GUID).digest('base64')
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`)
    const close = (code, reason = '') => {
      clients.delete(sock)
      const body = Buffer.alloc(2 + Buffer.byteLength(reason))
      body.writeUInt16BE(code)
      body.write(reason, 2)
      if (!sock.destroyed) sock.end(frame(0x8, body))
    }
    const timer = setTimeout(() => close(4401, 'auth timeout'), AUTH_MS)
    let authed = false
    let pending = false
    let buf = Buffer.alloc(0)
    sock.on('close', () => { clearTimeout(timer); clients.delete(sock) })
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      try {
        for (let f; (f = parseFrame(buf));) {
          buf = buf.subarray(f.size)
          if (f.opcode === 0x8) return close(1000)
          if (f.opcode === 0x9) { sock.write(frame(0xa, f.data)); continue }
          if (f.opcode === 0xa) continue
          if (f.opcode !== 0x1 || !f.fin) return close(1003, 'chỉ nhận khung chữ')
          if (authed || pending) continue // sau khi xác thực, tin từ trình duyệt không có nghĩa gì
          pending = true
          let token
          try { token = JSON.parse(f.data.toString()).token } catch { return close(4400, 'bad auth message') }
          check(token).then(() => {
            if (sock.destroyed) return
            clearTimeout(timer)
            authed = true
            clients.add(sock)
            sock.write(frame(0x1, 'ready'))
            beat ??= setInterval(() => { for (const c of clients) c.write(frame(0x9)) }, PING_MS).unref()
          }, () => close(4401, 'unauthorized'))
        }
      } catch { close(1002, 'protocol error') }
    })
  })
}
