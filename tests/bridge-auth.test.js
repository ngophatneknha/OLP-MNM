// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Zero-trust ở workflow-bridge: cổng 3000 mở cho mọi container cùng mạng Docker, nên bridge tự kiểm chữ ký token.
// Mã ca: BAUTH-xx.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { run, login } from './lib.js'

/** Chạy một đoạn Node ở trong container workflow-bridge (cùng mạng nội bộ với mọi dịch vụ), trả JSON in ra. */
const inBridge = (script) => JSON.parse(run('docker', ['compose', 'exec', '-T', 'workflow-bridge', 'node', '--input-type=module', '-e', script]).trim())
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const forged = (extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: 'x', iss: 'http://localhost:8081/realms/dxlab', azp: 'dxlab-app', realm_access: { roles: ['director'] }, exp: Math.floor(Date.now() / 1000) + 600, ...extra })}.`
const get = (path, token) => inBridge(`const r = await fetch('http://localhost:3000${path}', { headers: { authorization: 'Bearer ${token}' } }); console.log(JSON.stringify({ status: r.status }))`).status

describe('BAUTH: bridge kiểm chữ ký token ở mọi yêu cầu', () => {
  test('BAUTH-01 token tự viết roles=director, không chữ ký, gọi thẳng cổng 3000 trong mạng Docker bị 401', () => {
    assert.equal(get('/sensors', forged()), 401)
    assert.equal(get('/pki/ca', forged()), 401)
    assert.equal(get('/audit/verify', forged()), 401)
  })

  test('BAUTH-02 token thật của giám đốc vẫn qua; token của nhân viên không đủ quyền giám đốc (403, không phải 401)', async () => {
    assert.equal(get('/sensors', await login('director1')), 200)
    assert.equal(get('/sensors', await login('staff1')), 403)
  })
})
