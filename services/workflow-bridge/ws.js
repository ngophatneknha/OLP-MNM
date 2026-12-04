// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kênh thời gian thực bằng WebSocket tại /ws (thư viện `ws`, MIT), song song với SSE ở /events: cùng một "nhịp" không kèm dữ liệu,
// trình duyệt nhận nhịp rồi tự tải lại bằng GraphQL với token của chính mình.
// Trình duyệt không gửi được tiêu đề Authorization khi mở WebSocket, nên cổng API không xác thực được ở bước bắt tay:
// tin đầu tiên phải là {"token": "<access token Keycloak>"} trong 5 giây; bridge kiểm chữ ký RS256 bằng khóa công khai (JWKS)
// của realm dxlab và hạn dùng (thư viện `jose`, MIT). Token không nằm trên URL nên không lọt vào nhật ký truy cập.
import { WebSocketServer } from 'ws'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const KC = process.env.KEYCLOAK_INTERNAL_URL ?? 'http://keycloak:8080'
const MAX_CLIENTS = 500
const MAX_MESSAGE = 16 * 1024 // tin xác thực ngắn; trình duyệt không gửi dữ liệu qua kênh này
const AUTH_MS = 5000
const PING_MS = 15_000
const clients = new Set()
let beat

const jwks = createRemoteJWKSet(new URL(`${KC}/realms/dxlab/protocol/openid-connect/certs`))

/** Kiểm access token Keycloak: RS256, đúng khóa của realm dxlab, còn hạn. Trả claims; sai thì ném. */
export async function verifyToken(token) {
  if (String(token ?? '').split('.').length !== 3) throw new Error('token sai dạng')
  let payload
  try {
    ({ payload } = await jwtVerify(token, jwks, { algorithms: ['RS256'] }))
  } catch (err) {
    if (err.code === 'ERR_JWT_EXPIRED') throw new Error('token hết hạn')
    if (err.code === 'ERR_JOSE_ALG_NOT_ALLOWED') throw new Error('thuật toán ký không được nhận')
    throw new Error(`chữ ký token sai (${err.code ?? err.message})`)
  }
  // Keycloak ghi iss theo địa chỉ công khai, bridge tải JWKS theo địa chỉ nội bộ: chỉ so phần realm.
  if (!String(payload.iss ?? '').endsWith('/realms/dxlab')) throw new Error('token không thuộc realm dxlab')
  return payload
}

/** Báo mọi kết nối WebSocket đã xác thực rằng có dữ liệu mới. */
export function broadcast() {
  for (const ws of clients) ws.send('tick')
}
export const socketCount = () => clients.size

/** Gắn WebSocket vào máy chủ HTTP: mọi yêu cầu nâng cấp (upgrade) tới /ws. verify thay được khi kiểm thử. */
export function attachSocket(server, { verify: check = verifyToken } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE })
  server.on('upgrade', (req, sock, head) => {
    sock.on('error', () => {})
    if (new URL(req.url, 'http://x').pathname !== '/ws') return sock.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n')
    if (clients.size >= MAX_CLIENTS) return sock.end('HTTP/1.1 503 Service Unavailable\r\nretry-after: 10\r\nconnection: close\r\n\r\n')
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
        check(token).then(() => {
          if (ws.readyState !== ws.OPEN) return
          clearTimeout(timer)
          clients.add(ws)
          ws.send('ready')
          beat ??= setInterval(() => { for (const c of clients) c.ping() }, PING_MS).unref()
        }, () => ws.close(4401, 'unauthorized'))
      })
    })
  })
}
