// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Mốc neo chuỗi băm (anchor.js): ký, kiểm chữ ký, liên kết giữa các mốc, so đầu chuỗi. Không cần hệ thống chạy;
// ca ghi/đọc thật (kho S3, NATS, CSDL) nằm ở tests/audit.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { newCa, signPayload } from './pki.js'
import { verifyAnchor, checkLinks, compareHeads } from './anchor.js'

const sha = (s) => createHash('sha256').update(s).digest('hex')
const mint = (ca, body) => { const doc = JSON.stringify(body); return { doc, signature: signPayload(doc, ca.keyPem), cert: ca.certPem } }
const BODY = { v: 1, at: '2026-12-01T00:00:00.000Z', heads: { audit_log: { 'org:default': { last_id: 5, hash: 'a'.repeat(64), rows: 5 } } }, prev: null, incidents: { total: 0, acknowledged: 0, last: [] } }

test('ANCHOR-U1 mốc ký bằng khóa neo của nền tảng thì kiểm đúng', async () => {
  const ca = await newCa('anchor')
  assert.equal(verifyAnchor(mint(ca, BODY), ca.certPem), null)
})

test('ANCHOR-U2 (nghịch) sửa một byte nội dung mốc thì chữ ký không khớp', async () => {
  const ca = await newCa('anchor')
  const a = mint(ca, BODY)
  const tampered = { ...a, doc: a.doc.replace('"rows":5', '"rows":4') }
  assert.notEqual(tampered.doc, a.doc)
  assert.match(verifyAnchor(tampered, ca.certPem), /chữ ký mốc neo không khớp/)
  assert.match(verifyAnchor({ ...a, signature: Buffer.from('x').toString('base64') }, ca.certPem), /không khớp|hỏng/)
})

test('ANCHOR-U3 (nghịch) mốc do chứng thư lạ ký (kẻ có khóa S3 tự dựng mốc) bị từ chối, kể cả khi chữ ký tự nó đúng', async () => {
  const ca = await newCa('anchor')
  const stranger = await newCa('anchor') // cùng tên chủ thể nhưng khóa khác
  const forged = mint(stranger, BODY)
  assert.equal(verifyAnchor(forged, stranger.certPem), null, 'tự nó khớp')
  assert.match(verifyAnchor(forged, ca.certPem), /chứng thư lạ/)
  assert.match(verifyAnchor({ doc: forged.doc, signature: forged.signature, cert: ca.certPem }, ca.certPem), /không khớp/, 'mượn chứng thư thật, chữ ký lạ')
  assert.match(verifyAnchor({ doc: 5 }, ca.certPem), /thiếu/)
  assert.match(verifyAnchor(null, ca.certPem), /thiếu/)
})

test('ANCHOR-U4 chuỗi mốc: mỗi mốc ghi mã băm mốc trước; xóa hay thay một mốc ở giữa làm đứt chuỗi', async () => {
  const ca = await newCa('anchor')
  const chain = []
  for (let i = 0; i < 4; i++) {
    const a = mint(ca, { ...BODY, at: `2026-12-01T00:0${i}:00.000Z`, prev: chain.length ? sha(chain.at(-1).doc) : null })
    chain.push({ source: 's3', ref: `k${i}`, ...a, body: JSON.parse(a.doc) })
  }
  assert.deepEqual(checkLinks(chain), [])
  const gap = checkLinks([chain[0], chain[2], chain[3]])
  assert.equal(gap.length, 1)
  assert.match(gap[0], /k2.*không nối với mốc trước k0/)
  const forged = mint(ca, { ...BODY, at: '2026-12-01T00:01:30.000Z', prev: sha(chain[0].doc) }) // ký đúng nhưng không phải mốc cũ
  assert.equal(checkLinks([chain[0], { source: 's3', ref: 'x', ...forged, body: JSON.parse(forged.doc) }, chain[2]]).length, 1)
})

test('ANCHOR-U5 so đầu chuỗi: khớp thì không lỗi; mất dòng cuối, dòng bị thay, bớt dòng đều bị báo', () => {
  const was = { audit_log: { 'org:default': { last_id: 9, hash: 'h9', rows: 9 }, 'org:orgb': { last_id: 8, hash: 'b8', rows: 4 }, legacy: { last_id: 3, hash: 'l3', rows: 3 } }, submission_event: { last_id: 4, rows: 4 }, cold_archive: { default: { last_seq: 2, hash: 'c2', rows: 2 } } }
  const ok = { 'audit:org:default': { hash: 'h9', rows: 9 }, 'audit:org:orgb': { hash: 'b8', rows: 4 }, 'audit:legacy': { hash: 'l3', rows: 3 }, submission_event: { max: 6, rows: 6 }, 'cold:default': { hash: 'c2', rows: 2 } }
  assert.deepEqual(compareHeads(was, ok), [])
  assert.match(compareHeads(was, { ...ok, 'audit:org:default': { hash: null, rows: 8 } }).join('|'), /audit_log \(org:default\): mất dòng 9 đã được neo.*mất 1 dòng/)
  assert.match(compareHeads(was, { ...ok, 'audit:org:default': { hash: 'khac', rows: 9 } }).join('|'), /bị sửa sau khi neo/)
  const other = compareHeads(was, { ...ok, 'audit:org:orgb': { hash: null, rows: 0 } })
  assert.ok(other.length && other.every((p) => p.includes('org:orgb')), 'chuỗi tổ chức B mất dòng thì chỉ báo chuỗi B, chuỗi default vẫn sạch')
  assert.match(compareHeads(was, (({ 'audit:legacy': _gone, ...rest }) => rest)(ok)).join('|'), /audit_log \(legacy\): mất dòng 3/, 'cả chuỗi biến mất cũng bị báo')
  assert.match(compareHeads(was, { ...ok, submission_event: { max: 3, rows: 3 } }).join('|'), /mất các sự kiện cuối/)
  assert.match(compareHeads(was, { ...ok, 'cold:default': { hash: 'c2', rows: 1 } }).join('|'), /cold_archive \(default\): mất 1 dòng/)
})

test('ANCHOR-U6 (nghịch) stream mốc neo cấm xóa tin và cấm dọn, giữ mãi, không trùng chủ đề dx.>; tài khoản bridge không có quyền sửa, xóa stream đó', async () => {
  const { ANCHOR_CONFIG } = await import('./stream.js')
  const { readFileSync } = await import('node:fs')
  assert.equal(ANCHOR_CONFIG.deny_delete, true)
  assert.equal(ANCHOR_CONFIG.deny_purge, true)
  assert.equal(ANCHOR_CONFIG.max_age, 0, 'giữ mãi')
  assert.ok(ANCHOR_CONFIG.subjects.every((s) => !s.startsWith('dx.')))
  const conf = readFileSync(new URL('../../infra/nats/nats.conf', import.meta.url), 'utf8')
  const bridge = conf.slice(conf.indexOf('user: bridge'), conf.indexOf('user: reader'))
  assert.match(bridge, /STREAM\.CREATE\.DX_ANCHOR/)
  assert.doesNotMatch(bridge, /(UPDATE|DELETE|PURGE)\.DX_ANCHOR|MSG\.DELETE|DX_ANCHOR\.\>/)
})
