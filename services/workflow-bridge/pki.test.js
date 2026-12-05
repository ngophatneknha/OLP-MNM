// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newCa, newLeaf, canonicalPayload, signPayload, verifySignature, encryptKey, decryptKey, decryptStored, fingerprint, pkiConfigError, ensureLeaf, store, handlePki, serialOf, revokeUser, crlFor } from './pki.js'
// Chứng thư có hiệu lực từ lúc cấp, nên thời điểm ký thử phải là bây giờ (không được cố định ngày).
const NOW = new Date().toISOString()

const ev = { id: 7, submission_id: '11111111-1111-1111-1111-111111111111', step_key: 'truong_phong', action: 'approve', note: null, actor_id: 'u1', created_at: '2026-11-16T01:02:03.000Z' }
const setup = async (org = 'default') => {
  const ca = await newCa(org)
  const leaf = await newLeaf(ca, org, 'u1', 'Nguyễn Văn Á')
  const payload = canonicalPayload(ev, 'a'.repeat(64))
  return { ca, leaf, payload, signature: signPayload(payload, leaf.keyPem) }
}

test('chứng thư CA và người ký là X.509 hợp lệ, người ký do CA cấp', async () => {
  const { ca, leaf } = await setup()
  const caCert = new X509Certificate(ca.certPem)
  const cert = new X509Certificate(leaf.certPem)
  assert.equal(caCert.ca, true)
  assert.equal(cert.ca, false)
  assert.ok(caCert.verify(caCert.publicKey), 'CA tự ký')
  assert.ok(cert.checkIssued(caCert) && cert.verify(caCert.publicKey))
  assert.match(cert.subject, /Nguyễn Văn Á/)
  assert.match(caCert.subject, /DX-Lab CA default/)
  assert.match(fingerprint(leaf.certPem), /^[0-9a-f]{64}$/)
})

test('chữ ký đúng thì hợp lệ; sửa nội dung, chữ ký, hay dùng CA khác đều bị phát hiện', async () => {
  const { ca, leaf, payload, signature } = await setup()
  const base = { payload, signature, certPem: leaf.certPem, caPem: ca.certPem, signedAt: NOW }
  assert.equal(verifySignature(base).valid, true)
  assert.equal(verifySignature({ ...base, payload: payload.replace('approve', 'reject') }).valid, false, 'đổi hành động')
  assert.equal(verifySignature({ ...base, payload: payload.replace('u1', 'u2') }).valid, false, 'đổi người ký')
  const other = await setup('orgb')
  assert.equal(verifySignature({ ...base, caPem: other.ca.certPem }).valid, false, 'CA của tổ chức khác')
  assert.equal(verifySignature({ ...base, signature: other.signature }).valid, false, 'chữ ký của người khác')
  assert.equal(verifySignature({ ...base, certPem: other.leaf.certPem }).valid, false, 'chứng thư của tổ chức khác')
  assert.equal(verifySignature({ ...base, signedAt: '2040-01-01T00:00:00Z' }).valid, false, 'ký sau khi chứng thư hết hạn')
  assert.equal(verifySignature({ ...base, signature: 'rac' }).valid, false)
})

test('mã băm dữ liệu hồ sơ nằm trong bản tóm tắt: đổi dữ liệu thì chữ ký cũ không còn khớp', async () => {
  const { ca, leaf, signature } = await setup()
  const changed = canonicalPayload(ev, 'b'.repeat(64))
  assert.equal(verifySignature({ payload: changed, signature, certPem: leaf.certPem, caPem: ca.certPem, signedAt: NOW }).valid, false)
})

test('khóa riêng mã hóa khi lưu: giải mã đúng khóa chủ, sai khóa chủ hay bị sửa thì lỗi', async () => {
  const { leaf } = await setup()
  const stored = encryptKey(leaf.keyPem, 'khoa-chu')
  assert.ok(!stored.includes('PRIVATE KEY'))
  assert.equal(decryptKey(stored, 'khoa-chu'), leaf.keyPem)
  assert.throws(() => decryptKey(stored, 'sai'))
  const parts = stored.split(':'); parts[4] = Buffer.from('xx').toString('base64')
  assert.throws(() => decryptKey(parts.join(':'), 'khoa-chu'))
})

test('khóa chủ PKI: bắt buộc có, không được trùng HASURA_ADMIN_SECRET', () => {
  assert.match(pkiConfigError({ HASURA_ADMIN_SECRET: 'a' }), /Thiếu PKI_MASTER_KEY/)
  assert.match(pkiConfigError({ PKI_MASTER_KEY: '', HASURA_ADMIN_SECRET: 'a' }), /Thiếu PKI_MASTER_KEY/)
  assert.match(pkiConfigError({ PKI_MASTER_KEY: 'a', HASURA_ADMIN_SECRET: 'a' }), /không được trùng/)
  assert.equal(pkiConfigError({ PKI_MASTER_KEY: 'b', HASURA_ADMIN_SECRET: 'a' }), null)
})

test('khóa lưu bằng khóa cũ (HASURA_ADMIN_SECRET hay PKI_MASTER_KEY_PREVIOUS) vẫn đọc được; khóa lạ thì không', async () => {
  const saved = { ...process.env }
  Object.assign(process.env, { PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura', PKI_MASTER_KEY_PREVIOUS: 'khoa-truoc-do' })
  try {
    const { leaf } = await setup()
    for (const old of ['bi-mat-hasura', 'khoa-truoc-do']) assert.equal(decryptStored(encryptKey(leaf.keyPem, old)), leaf.keyPem, old)
    assert.equal(decryptStored(encryptKey(leaf.keyPem)), leaf.keyPem, 'ghi mới dùng PKI_MASTER_KEY')
    assert.throws(() => decryptStored(encryptKey(leaf.keyPem, 'khoa-la')))
    delete process.env.PKI_MASTER_KEY
    assert.throws(() => encryptKey(leaf.keyPem), /Thiếu PKI_MASTER_KEY/, 'thiếu khóa chủ thì không mã hóa bằng khóa mặc định nào khác')
  } finally {
    for (const k of ['PKI_MASTER_KEY', 'HASURA_ADMIN_SECRET', 'PKI_MASTER_KEY_PREVIOUS']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
})

/** Kho khóa giả trong bộ nhớ, cùng ngữ nghĩa chỉ-thêm với bảng pki_key. */
const fakeStore = () => {
  const rows = []
  const revoked = []
  rows.revoked = revoked
  Object.assign(store, {
    certs: async (subject) => rows.filter((r) => r.subject === subject || r.subject.startsWith(`${subject}#`)).map((r) => r.certPem),
    revocations: async (org) => revoked.filter((r) => r.org === org),
    revoke: async (r) => { if (!revoked.some((x) => x.serial === r.serial)) revoked.push({ ...r, at: Date.now() }) },
    isRevoked: async (serial) => revoked.some((r) => r.serial === serial),
    latest: async (subject) => rows.filter((r) => r.subject === subject || r.subject.startsWith(`${subject}#`)).at(-1) ?? null,
    renewals: async (subject) => rows.filter((r) => r.subject.startsWith(`${subject}#`)).length,
    insert: async (subject, _org, _kind, certPem, keyEnc) => { if (!rows.some((r) => r.subject === subject)) rows.push({ subject, certPem, keyEnc }) },
  })
  return rows
}

test('chứng thư người ký sắp hết hạn thì được cấp lại, chứng thư cũ vẫn giữ và chữ ký cũ vẫn kiểm được', async () => {
  const saved = { ...process.env }
  Object.assign(process.env, { PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura' })
  const rows = fakeStore()
  try {
    const day = 86_400_000
    const t0 = Date.now()
    const first = await ensureLeaf('default', 'u1', 'Nguyễn Văn Á', t0)
    assert.equal(rows.length, 2, 'CA và chứng thư người ký')
    assert.equal((await ensureLeaf('default', 'u1', 'Nguyễn Văn Á', t0 + 200 * day)).certPem, first.certPem, 'còn trên 30 ngày: dùng lại')
    assert.equal(rows.length, 2)
    const payload = canonicalPayload(ev, 'a'.repeat(64))
    const oldSignature = signPayload(payload, first.keyPem)
    const renewed = await ensureLeaf('default', 'u1', 'Nguyễn Văn Á', t0 + 340 * day) // còn 25 ngày
    assert.notEqual(renewed.certPem, first.certPem)
    assert.equal(rows.length, 3, 'thêm dòng mới, không sửa dòng cũ')
    assert.ok(rows.some((r) => r.certPem === first.certPem), 'chứng thư cũ vẫn còn')
    assert.equal(rows.at(-1).subject, 'user:default:u1#1')
    assert.ok(Date.parse(new X509Certificate(renewed.certPem).validTo) > t0 + 340 * day + 300 * day)
    assert.equal((await ensureLeaf('default', 'u1', 'Nguyễn Văn Á', t0 + 341 * day)).certPem, renewed.certPem, 'sau khi cấp lại dùng bản mới')
    assert.equal(rows.length, 3)
    const ca = (await store.latest('ca:default')).certPem
    assert.equal(verifySignature({ payload, signature: oldSignature, certPem: first.certPem, caPem: ca, signedAt: new Date(t0).toISOString() }).valid, true, 'chữ ký cũ vẫn hợp lệ với chứng thư cũ')
    const expired = await ensureLeaf('default', 'u1', 'Nguyễn Văn Á', t0 + 340 * day + 400 * day) // bản thứ hai cũng đã hết hạn
    assert.notEqual(expired.certPem, renewed.certPem, 'chứng thư đã hết hạn cũng được cấp lại thay vì báo lỗi')
    assert.equal(rows.at(-1).subject, 'user:default:u1#2')
  } finally {
    for (const k of ['PKI_MASTER_KEY', 'HASURA_ADMIN_SECRET']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
})

test('GET /pki/ca chỉ đọc chứng thư: chưa có CA thì 404 và không tạo bản ghi nào, không giải mã khóa riêng', async () => {
  const saved = { ...process.env }
  Object.assign(process.env, { PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura' })
  const rows = fakeStore()
  const calls = []
  const origLatest = store.latest
  store.latest = async (...a) => { calls.push('latest'); return origLatest(...a) } // latest là đường đọc cả khóa riêng
  store.cert = async (subject) => rows.find((r) => r.subject === subject)?.certPem ?? null
  const get = async (org) => {
    const out = {}
    const req = { method: 'GET', url: '/pki/ca', headers: {}, claims: { sub: 'u1', org_id: org } }
    const res = { writeHead(status) { out.status = status; return this }, end(body) { out.body = body } }
    await handlePki(req, res)
    return out
  }
  try {
    const none = await get('default')
    assert.equal(none.status, 404)
    assert.equal(rows.length, 0, 'GET không được tạo CA')
    assert.deepEqual(calls, [], 'GET không được đọc/giải mã cột khóa riêng')
    await ensureLeaf('default', 'u1', 'A') // lần ký đầu tiên tạo CA
    calls.length = 0
    const ok = await get('default')
    assert.equal(ok.status, 200)
    assert.match(ok.body, /BEGIN CERTIFICATE/)
    assert.doesNotMatch(ok.body, /PRIVATE KEY/)
    assert.deepEqual(calls, [])
    assert.equal((await get('orgb')).status, 404, 'tổ chức khác chưa có CA')
    const anon = {}
    await handlePki({ method: 'GET', url: '/pki/ca', headers: {}, claims: {} }, { writeHead(s) { anon.status = s; return this }, end() {} })
    assert.equal(anon.status, 401, 'không có token đã xác thực thì không đọc được')
  } finally {
    for (const k of ['PKI_MASTER_KEY', 'HASURA_ADMIN_SECRET']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
})

test('thu hồi chứng thư: chữ ký trước lúc thu hồi vẫn hợp lệ, sau lúc thu hồi thì không', async () => {
  const { ca, leaf, payload, signature } = await setup()
  const base = { payload, signature, certPem: leaf.certPem, caPem: ca.certPem }
  const revokedAt = Date.now()
  assert.equal(verifySignature({ ...base, signedAt: new Date(revokedAt - 1000).toISOString(), revokedAt }).valid, true, 'ký trước khi thu hồi')
  const after = verifySignature({ ...base, signedAt: new Date(revokedAt + 1000).toISOString(), revokedAt })
  assert.equal(after.valid, false, 'ký sau khi thu hồi')
  assert.match(after.reason, /thu hồi/)
  assert.match(serialOf(leaf.certPem), /^[0-9a-f]{1,64}$/)
  assert.equal(serialOf(leaf.certPem), new X509Certificate(leaf.certPem).serialNumber.toLowerCase().replace(/^0+(?=.)/, ''))
})

test('POST /pki/revoke và GET /pki/crl: chỉ giám đốc thu hồi; CRL do CA ký, OpenSSL kiểm được, có đúng sê-ri và lý do; người bị thu hồi được cấp chứng thư mới', async () => {
  const saved = { ...process.env }
  Object.assign(process.env, { PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura' })
  const rows = fakeStore()
  const call = async (method, url, claims, body) => {
    const out = {}
    const req = { method, url, headers: {}, claims, async * [Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)) } }
    const res = { writeHead(status) { out.status = status; return this }, end(b) { out.body = b } }
    await handlePki(req, res)
    return out
  }
  const user = '22222222-2222-2222-2222-222222222222'
  const director = { sub: 'gd', org_id: 'default', realm_access: { roles: ['staff', 'director'] } }
  const dir = mkdtempSync(join(tmpdir(), 'crl-'))
  try {
    const first = await ensureLeaf('default', user, 'Trần Thị B')
    assert.equal((await call('POST', '/pki/revoke', { sub: 'nv', org_id: 'default', realm_access: { roles: ['staff', 'manager'] } }, { user_id: user })).status, 403, 'trưởng phòng không thu hồi được')
    assert.equal((await call('POST', '/pki/revoke', director, { user_id: 'khong-phai-uuid' })).status, 400)
    assert.equal((await call('POST', '/pki/revoke', director, { user_id: user, reason: 'vui' })).status, 400, 'lý do lạ')
    assert.equal((await call('POST', '/pki/revoke', { ...director, org_id: 'orgb' }, { user_id: user })).status, 404, 'giám đốc tổ chức khác không thấy chứng thư này')
    const ok = await call('POST', '/pki/revoke', director, { user_id: user, reason: 'keyCompromise' })
    assert.equal(ok.status, 200)
    assert.deepEqual(JSON.parse(ok.body), { revoked: 1, serials: [serialOf(first.certPem)] })
    assert.equal(JSON.parse((await call('POST', '/pki/revoke', director, { user_id: user })).body).revoked, 0, 'thu hồi lại không thêm dòng')
    const crl = await call('GET', '/pki/crl', director)
    assert.equal(crl.status, 200)
    writeFileSync(join(dir, 'crl.pem'), crl.body)
    writeFileSync(join(dir, 'ca.pem'), (await store.latest('ca:default')).certPem)
    const out = spawnSync('openssl', ['crl', '-in', join(dir, 'crl.pem'), '-CAfile', join(dir, 'ca.pem'), '-noout', '-text'], { encoding: 'utf8' })
    assert.equal(out.status, 0, out.stderr)
    const text = out.stdout + out.stderr // OpenSSL in "verify OK" ra stderr
    assert.match(text, new RegExp(`Serial Number: 0*${serialOf(first.certPem).toUpperCase()}\\b`), 'sê-ri trong CRL')
    assert.match(text, /CRL Number:\s+\d+/, 'có số thứ tự CRL (RFC 5280)')
    assert.match(text, /Key Compromise/)
    assert.match(text, /DX-Lab CA default/)
    assert.match(text, /verify OK/, 'OpenSSL kiểm chữ ký CRL bằng chứng thư CA')
    const next = await ensureLeaf('default', user, 'Trần Thị B')
    assert.notEqual(next.certPem, first.certPem, 'bị thu hồi thì lần ký sau cấp chứng thư mới')
    assert.equal((await call('GET', '/pki/crl', { sub: 'x', org_id: 'orgb' })).status, 404, 'tổ chức chưa có CA')
    assert.equal(await crlFor('orgb'), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    for (const k of ['PKI_MASTER_KEY', 'HASURA_ADMIN_SECRET']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
})
