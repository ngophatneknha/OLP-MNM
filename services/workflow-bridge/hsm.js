// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Gọi trạm HSM (infra/hsm, profile hsm): khóa riêng sinh và nằm trong token PKCS#11, bridge chỉ nhận khóa công khai và chữ ký.
// Bật bằng HSM_URL (vd. http://hsm:8100) và HSM_TOKEN. Không đặt HSM_URL thì pki.js dùng khóa phần mềm như trước.
import { webcrypto } from 'node:crypto'

export const hsmEnabled = (env = process.env) => Boolean(env.HSM_URL)

/** Lỗi cấu hình (null nếu ổn hoặc không bật HSM). bridge.js gọi lúc khởi động. */
export function hsmConfigError(env = process.env) {
  if (!hsmEnabled(env)) return null
  if (!/^https?:\/\/[^/]+$/.test(env.HSM_URL)) return 'HSM_URL phải có dạng http://<máy>:<cổng> (vd. http://hsm:8100)'
  if (!env.HSM_TOKEN || env.HSM_TOKEN.length < 8 || env.HSM_TOKEN.startsWith('change-me')) return 'Bật HSM thì phải đặt HSM_TOKEN riêng, ít nhất 8 ký tự'
  return null
}

async function call(method, path, body) {
  // Khóa đã nằm trong HSM mà HSM_URL bị bỏ: từ chối rõ ràng, KHÔNG lùi về khóa phần mềm (xóa một biến môi trường không được vô hiệu HSM).
  if (!hsmEnabled()) throw new Error('Khóa ký nằm trong HSM nhưng HSM_URL đang trống: bật lại profile hsm và đặt HSM_URL, HSM_TOKEN')
  const res = await fetch(`${process.env.HSM_URL}${path}`, {
    method, headers: { authorization: `Bearer ${process.env.HSM_TOKEN}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`HSM ${method} ${path.split('/').slice(0, 2).join('/')}: ${res.status} ${json.message ?? ''}`.trim())
  return json
}

/** Sinh cặp khóa ECDSA P-256 trong HSM (đã có nhãn này thì lấy lại khóa cũ). Trả khóa công khai dạng SPKI DER. */
export async function hsmCreateKey(label) {
  return Buffer.from((await call('POST', '/keys', { label })).spki, 'base64')
}

/** Ký ECDSA-SHA256 trong HSM. Trả chữ ký dạng r||s (IEEE P1363), như WebCrypto. */
export async function hsmSign(label, data) {
  return Buffer.from((await call('POST', '/sign', { label, data: Buffer.from(data).toString('base64') })).signature, 'base64')
}

/** Các cờ bảo vệ của khóa đọc từ token (kiểm thử và trang vận hành dùng). */
export const hsmDescribe = (label) => call('GET', `/keys/${encodeURIComponent(label)}`)

/** Đổi chữ ký ECDSA r||s (P1363) sang DER (SEQUENCE { INTEGER r, INTEGER s }), dạng node:crypto và X.509 dùng. */
export function p1363ToDer(sig) {
  const half = sig.length / 2
  const int = (b) => {
    let i = 0
    while (i < b.length - 1 && b[i] === 0) i++
    const v = b.subarray(i)
    const body = v[0] & 0x80 ? Buffer.concat([Buffer.from([0]), v]) : v
    return Buffer.concat([Buffer.from([0x02, body.length]), body])
  }
  const seq = Buffer.concat([int(sig.subarray(0, half)), int(sig.subarray(half))])
  return Buffer.concat([Buffer.from([0x30, seq.length]), seq])
}

/** "Khóa" đại diện cho khóa riêng trong HSM: @peculiar/x509 chỉ đọc .algorithm rồi gọi crypto.subtle.sign với nó. */
export const hsmKey = (label) => ({ hsmLabel: label, algorithm: { name: 'ECDSA', namedCurve: 'P-256' }, type: 'private', extractable: false, usages: ['sign'] })

/** WebCrypto như node:crypto, riêng subtle.sign với khóa HSM thì chuyển sang trạm HSM. Truyền cho X509CertificateGenerator.create. */
export const hsmCrypto = {
  getRandomValues: (a) => webcrypto.getRandomValues(a),
  randomUUID: () => webcrypto.randomUUID(),
  subtle: new Proxy(webcrypto.subtle, {
    get(target, prop) {
      if (prop === 'sign') {
        return async (alg, key, data) => {
          if (!key?.hsmLabel) return target.sign(alg, key, data)
          const sig = await hsmSign(key.hsmLabel, Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data))
          return sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength)
        }
      }
      const v = target[prop]
      return typeof v === 'function' ? v.bind(target) : v
    },
  }),
}
