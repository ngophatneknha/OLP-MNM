// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kênh thời gian thực bằng WebSocket tại /ws (thư viện `ws`, MIT), song song với SSE ở /events: cùng một "nhịp" không kèm dữ liệu,
// trình duyệt nhận nhịp rồi tự tải lại bằng GraphQL với token của chính mình.
// Trình duyệt không gửi được tiêu đề Authorization khi mở WebSocket, nên cổng API không xác thực được ở bước bắt tay:
// tin đầu tiên phải là {"token": "<access token Keycloak>"} trong 5 giây; bridge kiểm chữ ký RS256 bằng khóa công khai (JWKS)
// của realm dxlab và hạn dùng (auth.js). Token không nằm trên URL nên không lọt vào nhật ký truy cập.
import { WebSocketServer } from 'ws'
import { BlockList, isIP } from 'node:net'
import { verifyToken } from './auth.js'

// Giới hạn tính cả kết nối đang chờ xác thực (kẻ tấn công mở rồi không gửi token vẫn chiếm chỗ tới hết AUTH_MS), và theo từng IP.
const { WS_MAX_CLIENTS = '500', WS_MAX_PER_IP = '20', WS_TRUSTED_PROXIES = '' } = process.env
const MAX_MESSAGE = 16 * 1024 // tin xác thực ngắn; trình duyệt không gửi dữ liệu qua kênh này
const AUTH_MS = 5000
const PING_MS = 15_000
const clients = new Set()
let beat

/** Báo mọi kết nối WebSocket đã xác thực rằng có dữ liệu mới. */
export function broadcast() {
  for (const ws of clients) ws.send('tick')
}
export const socketCount = () => clients.size

/** Danh sách proxy tin cậy (IP hoặc mạng IPv4 dạng a.b.c.d/n, cách nhau bằng dấu phẩy) -> hàm kiểm địa chỉ. */
function trustList(text) {
  const list = new BlockList()
  for (const item of String(text).split(',').map((x) => x.trim()).filter(Boolean)) {
    const [addr, bits] = item.split('/')
    if (isIP(addr) !== 4) continue
    if (bits === undefined) list.addAddress(addr, 'ipv4')
    else list.addSubnet(addr, Number(bits), 'ipv4')
  }
  return (ip) => isIP(ip) === 4 && list.check(ip, 'ipv4')
}
const plain = (ip) => String(ip ?? '').replace(/^::ffff:/, '')

/**
 * IP thật của người gọi: địa chỉ của kết nối TCP. Tiêu đề X-Forwarded-For chỉ được tin khi kết nối đến từ proxy tin cậy
 * (APISIX, cấu hình WS_TRUSTED_PROXIES); khi đó lấy mục cuối, tức địa chỉ mà chính proxy đã thấy.
 */
export function clientIp(req, isTrusted) {
  const peer = plain(req.socket.remoteAddress)
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean).at(-1)
  return isTrusted(peer) && fwd ? plain(fwd) : peer
}

/** Gắn WebSocket vào máy chủ HTTP: mọi yêu cầu nâng cấp (upgrade) tới /ws. verify thay được khi kiểm thử. */
export function attachSocket(server, { verify: check = verifyToken, maxClients = Number(WS_MAX_CLIENTS), maxPerIp = Number(WS_MAX_PER_IP), trustedProxies = WS_TRUSTED_PROXIES } = {}) {
  const isTrusted = trustList(trustedProxies)
  const open = new Set() // mọi kết nối đã bắt tay, kể cả chưa xác thực
  const perIp = new Map()
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE })
  server.on('upgrade', (req, sock, head) => {
    sock.on('error', () => {})
    if (new URL(req.url, 'http://x').pathname !== '/ws') return sock.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n')
    const ip = clientIp(req, isTrusted)
    if (open.size >= maxClients || (perIp.get(ip) ?? 0) >= maxPerIp) return sock.end('HTTP/1.1 503 Service Unavailable\r\nretry-after: 10\r\nconnection: close\r\n\r\n')
    open.add(sock)
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1)
    sock.once('close', () => {
      open.delete(sock)
      if ((perIp.get(ip) ?? 1) <= 1) perIp.delete(ip)
      else perIp.set(ip, perIp.get(ip) - 1)
    })
    wss.handleUpgrade(req, sock, head, (ws) => {
      const timer = setTimeout(() => ws.close(4401, 'auth timeout'), AUTH_MS)
      let pending = false
      ws.on('error', () => {})
      ws.on('close', () => { clearTimeout(timer); clients.delete(ws) })
      ws.on('message', (data, binary) => {
        if (binary) return ws.close(1003, 'chỉ nhận khung chữ')
        if (pending) return // sau tin xác thực, tin từ trình duyệt không có nghĩa gì
        pending = true
        let token
        try { token = JSON.parse(data.toString()).token } catch { return ws.close(4400, 'bad auth message') }
        check(token).then((claims) => {
          if (ws.readyState !== ws.OPEN) return
          clearTimeout(timer)
          // Cắt kết nối đúng lúc token hết hạn (mã 4401); trình duyệt nối lại bằng token mới.
          if (claims?.exp) {
            const expiry = setTimeout(() => ws.close(4401, 'token expired'), Math.min(Math.max(claims.exp * 1000 - Date.now(), 0), 2 ** 31 - 1))
            ws.on('close', () => clearTimeout(expiry))
          }
          clients.add(ws)
          ws.send('ready')
          beat ??= setInterval(() => { for (const c of clients) c.ping() }, PING_MS).unref()
        }, () => ws.close(4401, 'unauthorized'))
      })
    })
  })
}
