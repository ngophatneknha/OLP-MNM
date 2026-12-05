// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryHash, rolesOf, orgOf } from './cold.js'

test('mã băm dòng sổ phụ thuộc mọi thành phần (đổi một thứ là đổi mã)', () => {
  const zero = '0'.repeat(64)
  const base = entryHash(zero, 'a'.repeat(64), 3, '2026/11/x.jsonl')
  assert.match(base, /^[0-9a-f]{64}$/)
  assert.notEqual(base, entryHash('1'.repeat(64), 'a'.repeat(64), 3, '2026/11/x.jsonl'))
  assert.notEqual(base, entryHash(zero, 'b'.repeat(64), 3, '2026/11/x.jsonl'))
  assert.notEqual(base, entryHash(zero, 'a'.repeat(64), 4, '2026/11/x.jsonl'))
  assert.notEqual(base, entryHash(zero, 'a'.repeat(64), 3, '2026/11/y.jsonl'))
})

test('claims chỉ lấy từ req.claims đã xác thực: token tự viết trong tiêu đề không có giá trị', () => {
  assert.deepEqual(rolesOf({ claims: { realm_access: { roles: ['director'] } }, headers: {} }), ['director'])
  const forged = `x.${Buffer.from(JSON.stringify({ realm_access: { roles: ['director'] } })).toString('base64url')}.y`
  assert.deepEqual(rolesOf({ headers: { authorization: `Bearer ${forged}` } }), [], 'chưa qua authenticate thì không có vai trò')
  assert.deepEqual(rolesOf({ headers: {} }), [])
})

test('tổ chức lấy từ token: thiếu claim là mặc định, mã lạ bị từ chối', () => {
  const req = (claims) => ({ claims, headers: {} })
  assert.equal(orgOf(req({})), 'default')
  assert.equal(orgOf(req({ org_id: 'orgb' })), 'orgb')
  assert.throws(() => orgOf(req({ org_id: "x'; drop table app;--" })), /không hợp lệ/)
  assert.throws(() => orgOf(req({ org_id: 5 })), /không hợp lệ/)
})
