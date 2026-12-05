// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Khóa riêng trong HSM (hsm.js, pki.js): một trạm HSM giả trong bộ nhớ (thay fetch) đóng vai infra/hsm, nên không cần Docker.
// Ca chạy thật với SoftHSM2 nằm ở tests/pki.test.js (HSM-xx).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { X509Certificate, generateKeyPairSync, sign, verify, createPublicKey } from 'node:crypto'
import { p1363ToDer, hsmConfigError } from './hsm.js'
import { ensureLeaf, ensureCa, ensureAnchorKey, signWith, signPayload, canonicalPayload, verifySignature, issuerAmong, caCerts, store } from './pki.js'
import { verifyAnchor } from './anchor.js'

const ev = { id: 9, submission_id: '11111111-1111-1111-1111-111111111111', step_key: 'truong_phong', action: 'approve', note: null, actor_id: 'u1', created_at: new Date().toISOString() }

/** Trạm HSM giả: cùng API với infra/hsm/server.py, khóa riêng giữ trong Map, không bao giờ trả ra ngoài. */
function fakeHsm() {
  const keys = new Map()
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url)
    if (u.origin !== 'http://hsm:8100') return realFetch(url, init)
    const body = init.body ? JSON.parse(init.body) : {}
    calls.push(`${init.method} ${u.pathname}`)
    const reply = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })
    if (init.headers?.authorization !== 'Bearer token-hsm-thu') return reply(401, { message: 'sai token' })
    if (init.method === 'POST' && u.pathname === '/keys') {
      if (!keys.has(body.label)) keys.set(body.label, generateKeyPairSync('ec', { namedCurve: 'P-256' }))
      return reply(200, { label: body.label, spki: keys.get(body.label).publicKey.export({ type: 'spki', format: 'der' }).toString('base64') })
    }
    if (init.method === 'POST' && u.pathname === '/sign') {
      const k = keys.get(body.label)
      if (!k) return reply(404, { message: 'Không có khóa này' })
      return reply(200, { signature: sign('sha256', Buffer.from(body.data, 'base64'), { key: k.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64') })
    }
    return reply(404, {})
  }
  return { keys, calls, restore: () => { globalThis.fetch = realFetch } }
}
const fakeStore = () => {
  const rows = []
  Object.assign(store, {
    latest: async (subject) => rows.filter((r) => r.subject === subject || r.subject.startsWith(`${subject}#`)).at(-1) ?? null,
    renewals: async (subject) => rows.filter((r) => r.subject.startsWith(`${subject}#`)).length,
    certs: async (subject) => rows.filter((r) => r.subject === subject || r.subject.startsWith(`${subject}#`)).map((r) => r.certPem),
    insert: async (subject, _org, _kind, certPem, keyEnc) => { if (!rows.some((r) => r.subject === subject)) rows.push({ subject, certPem, keyEnc }) },
    isRevoked: async () => false, // không thu hồi gì trong các ca HSM
  })
  return rows
}
async function withEnv(env, fn) {
  const saved = { ...process.env }
  Object.assign(process.env, env)
  try { return await fn() } finally {
    for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
}
const HSM_ENV = { PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura', HSM_URL: 'http://hsm:8100', HSM_TOKEN: 'token-hsm-thu' }

test('HSM-U1 đổi chữ ký r||s sang DER: node:crypto kiểm đúng, kể cả khi r hay s có bit cao hoặc số 0 đầu', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  for (let i = 0; i < 64; i++) {
    const data = Buffer.from(`du lieu ${i}`)
    const raw = sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    const der = p1363ToDer(raw)
    assert.ok(verify('sha256', data, { key: publicKey, dsaEncoding: 'der' }, der), `lần ${i}`)
    assert.equal(der[0], 0x30, 'SEQUENCE')
  }
})

test('HSM-U2 cấu hình: bật HSM thì bắt buộc token riêng; không bật thì không đòi gì', () => {
  assert.equal(hsmConfigError({}), null)
  assert.match(hsmConfigError({ HSM_URL: 'http://hsm:8100' }), /HSM_TOKEN/)
  assert.match(hsmConfigError({ HSM_URL: 'http://hsm:8100', HSM_TOKEN: 'change-me-hsm' }), /HSM_TOKEN/)
  assert.match(hsmConfigError({ HSM_URL: 'hsm:8100', HSM_TOKEN: 'token-hsm-thu' }), /HSM_URL/)
  assert.equal(hsmConfigError({ HSM_URL: 'http://hsm:8100', HSM_TOKEN: 'token-hsm-thu' }), null)
})

test('HSM-U3 bật HSM: CA và chứng thư người ký dựng bằng khóa trong HSM, CSDL chỉ giữ nhãn khóa, chữ ký kiểm đúng theo chuỗi chứng thư', async () => {
  const hsm = fakeHsm()
  const rows = fakeStore()
  try {
    await withEnv(HSM_ENV, async () => {
      const leaf = await ensureLeaf('default', 'u1', 'Nguyễn Văn Á')
      assert.equal(rows.length, 2)
      for (const r of rows) {
        assert.match(r.keyEnc, /^hsm:/, `${r.subject}: CSDL chỉ giữ nhãn khóa`)
        assert.doesNotMatch(r.keyEnc, /PRIVATE|v1:/)
      }
      assert.deepEqual([...hsm.keys.keys()].sort(), ['ca:default', 'user:default:u1'])
      assert.equal(leaf.keyPem, undefined, 'bridge không cầm khóa riêng')
      const ca = new X509Certificate((await store.latest('ca:default')).certPem)
      const cert = new X509Certificate(leaf.certPem)
      assert.ok(ca.ca && ca.verify(ca.publicKey), 'CA tự ký bằng khóa trong HSM')
      assert.ok(cert.checkIssued(ca) && cert.verify(ca.publicKey), 'người ký do CA (khóa trong HSM) cấp')
      assert.ok(createPublicKey(leaf.certPem).equals(hsm.keys.get('user:default:u1').publicKey), 'chứng thư mang đúng khóa công khai của HSM')
      const payload = canonicalPayload(ev, 'b'.repeat(64))
      const signature = await signWith(leaf, payload)
      assert.equal(verifySignature({ payload, signature, certPem: leaf.certPem, caPem: ca.toString(), signedAt: new Date().toISOString() }).valid, true)
    })
  } finally { hsm.restore() }
})

test('HSM-U4 khóa phần mềm có sẵn được thay bằng khóa HSM ở lần dùng kế tiếp; chữ ký cũ vẫn kiểm được với CA cũ', async () => {
  const rows = fakeStore()
  const payload = canonicalPayload(ev, 'c'.repeat(64))
  const before = await withEnv({ PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura', HSM_URL: '' }, async () => {
    const leaf = await ensureLeaf('default', 'u1', 'A')
    return { leaf, ca: (await store.latest('ca:default')).certPem, signature: signPayload(payload, leaf.keyPem) }
  })
  assert.ok(rows.every((r) => r.keyEnc.startsWith('v1:')), 'trước khi bật HSM: khóa phần mềm mã hóa')
  const hsm = fakeHsm()
  try {
    await withEnv(HSM_ENV, async () => {
      const leaf = await ensureLeaf('default', 'u1', 'A')
      assert.deepEqual(rows.map((r) => r.subject), ['ca:default', 'user:default:u1', 'ca:default#1', 'user:default:u1#1'], 'thêm dòng mới, dòng cũ giữ nguyên')
      assert.ok(rows.slice(2).every((r) => r.keyEnc.startsWith('hsm:')))
      const ca = await ensureCa('default')
      assert.equal(ca.hsm, 'ca:default#1')
      assert.ok(new X509Certificate(leaf.certPem).checkIssued(new X509Certificate(ca.certPem)), 'người ký mới do CA mới cấp')
      assert.equal(verifySignature({ payload, signature: before.signature, certPem: before.leaf.certPem, caPem: before.ca, signedAt: new Date().toISOString() }).valid, true, 'chữ ký cũ, CA cũ')
      const cas = await caCerts('default')
      assert.equal(cas.length, 2)
      assert.equal(issuerAmong(before.leaf.certPem, cas), before.ca, 'hai CA cùng tên: chứng thư cũ tìm đúng CA cũ (kiểm chữ ký, không chỉ so tên)')
      assert.equal(issuerAmong(leaf.certPem, cas), ca.certPem, 'chứng thư mới tìm đúng CA mới')
      assert.equal((await ensureLeaf('default', 'u1', 'A')).certPem, leaf.certPem, 'đã ở HSM thì dùng tiếp, không cấp thêm')
      assert.equal(rows.length, 4)
    })
  } finally { hsm.restore() }
})

test('HSM-U5 khóa neo chuyển sang HSM: mốc cũ (trước lúc thay) vẫn hợp lệ, mốc MỚI ký bằng khóa cũ bị từ chối', async () => {
  const rows = fakeStore()
  const old = await withEnv({ PKI_MASTER_KEY: 'khoa-moi', HASURA_ADMIN_SECRET: 'bi-mat-hasura', HSM_URL: '' }, () => ensureAnchorKey())
  const mint = (k, at) => { const doc = JSON.stringify({ v: 1, at }); return { doc, signature: signPayload(doc, k.keyPem), cert: k.certPem } }
  const oldAnchor = mint(old, new Date(Date.now() - 3_600_000).toISOString())
  const hsm = fakeHsm()
  try {
    await withEnv(HSM_ENV, async () => {
      const key = await ensureAnchorKey()
      assert.equal(key.hsm, 'anchor#1')
      const certs = rows.map((r) => r.certPem)
      assert.equal(verifyAnchor(oldAnchor, certs), null, 'mốc ghi trước lúc thay khóa')
      assert.match(verifyAnchor(mint(old, new Date().toISOString()), certs), /đã bị thay/, 'kẻ giữ khóa phần mềm cũ không ký được mốc mới')
      const doc = JSON.stringify({ v: 1, at: new Date().toISOString() })
      assert.equal(verifyAnchor({ doc, signature: await signWith(key, doc), cert: key.certPem }, certs), null, 'mốc mới ký trong HSM')
    })
  } finally { hsm.restore() }
})

test('HSM-U7 tắt HSM (bỏ HSM_URL) sau khi khóa đã ở HSM: từ chối ký với lời rõ ràng, không lùi về hay sinh khóa phần mềm', async () => {
  const rows = fakeStore()
  const hsm = fakeHsm()
  try {
    await withEnv(HSM_ENV, () => ensureLeaf('default', 'u1', 'A'))
    const before = rows.length
    await withEnv({ ...HSM_ENV, HSM_URL: '' }, async () => {
      const leaf = await ensureLeaf('default', 'u1', 'A')
      assert.equal(leaf.hsm, 'user:default:u1', 'vẫn là khóa trong HSM')
      await assert.rejects(() => signWith(leaf, 'du lieu'), /HSM_URL đang trống/)
    })
    assert.equal(rows.length, before, 'không sinh thêm khóa phần mềm nào')
  } finally { hsm.restore() }
})

test('HSM-U6 HSM từ chối (sai token, mất khóa) thì báo lỗi rõ, không lùi về khóa phần mềm', async () => {
  fakeStore()
  const hsm = fakeHsm()
  try {
    await withEnv({ ...HSM_ENV, HSM_TOKEN: 'token-sai-khac' }, async () => {
      await assert.rejects(() => ensureLeaf('default', 'u1', 'A'), /HSM POST \/keys: 401/)
    })
    await withEnv(HSM_ENV, async () => {
      await assert.rejects(() => signWith({ hsm: 'khong-co' }, 'x'), /HSM POST \/sign: 404/)
    })
  } finally { hsm.restore() }
})
