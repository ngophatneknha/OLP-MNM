// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm access token Keycloak dùng chung cho HTTP (bridge.js) và WebSocket (ws.js): chữ ký RS256 theo khóa công khai (JWKS)
// của realm dxlab, hạn dùng, người phát hành (iss). Thư viện `jose` (MIT).
import { createRemoteJWKSet, jwtVerify } from 'jose'

const KC = process.env.KEYCLOAK_INTERNAL_URL ?? 'http://keycloak:8080'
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
