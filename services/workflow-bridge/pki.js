// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Chữ ký số cho phê duyệt (PKI phần mềm): chứng thư X.509 dựng bằng thư viện @peculiar/x509 (MIT), ký và kiểm bằng node:crypto.
//  - Mỗi tổ chức có một CA riêng (chứng thư X.509 tự ký, khóa ECDSA P-256).
//  - Mỗi người duyệt có chứng thư riêng do CA của tổ chức cấp ở lần ký đầu tiên (hiệu lực 1 năm).
//  - Mỗi hành động duyệt/từ chối được ký ECDSA-SHA256 trên bản tóm tắt chuẩn hóa (hồ sơ, bước, hành động, ghi chú, người ký, mã băm dữ liệu hồ sơ).
//  - GET /signatures/verify?submission=<id> kiểm từng chữ ký theo chuỗi chứng thư tới CA; GET /pki/ca tải chứng thư CA của tổ chức mình.
// shortcut: PKI phần mềm. Khóa riêng nằm trong CSDL, mã hóa AES-256-GCM bằng khóa chủ PKI_MASTER_KEY (bắt buộc, khác HASURA_ADMIN_SECRET),
// ký thay người dùng ngay tại máy chủ sau khi họ đăng nhập và duyệt. Chưa có HSM, chưa thu hồi chứng thư (CRL/OCSP), chưa có dấu thời gian
// của bên thứ ba. Cần giá trị pháp lý cao thì ký ở thiết bị người dùng và giữ khóa CA trong HSM hoặc két (OpenBao transit).
import { createPrivateKey, createPublicKey, randomBytes, scryptSync, createCipheriv, createDecipheriv, sign, verify, X509Certificate, webcrypto } from 'node:crypto'
import 'reflect-metadata' // tsyringe (bên trong @peculiar/x509) cần
import * as x509 from '@peculiar/x509'
import { HttpError, asUser } from './files.js'
import { claimsOf, orgOf } from './cold.js'
import { sql, lit } from './db.js'

/** Lỗi cấu hình khóa chủ (null nếu ổn): bắt buộc có PKI_MASTER_KEY riêng, không dùng chung bí mật quản trị Hasura. bridge.js gọi lúc khởi động. */
export function pkiConfigError(env = process.env) {
  if (!env.PKI_MASTER_KEY) return 'Thiếu PKI_MASTER_KEY: đặt một khóa riêng để mã hóa khóa riêng của chữ ký số (xem .env.example)'
  if (env.PKI_MASTER_KEY === env.HASURA_ADMIN_SECRET) return 'PKI_MASTER_KEY không được trùng HASURA_ADMIN_SECRET: lộ bí mật quản trị sẽ lộ luôn khóa ký số'
  return null
}
const MASTER = () => {
  const error = pkiConfigError()
  if (error) throw new Error(error)
  return process.env.PKI_MASTER_KEY
}
/** Khóa chủ cũ còn giải mã được các dòng pki_key đã lưu (bảng này chỉ thêm, không sửa được): PKI_MASTER_KEY_PREVIOUS (cách nhau bằng
 *  dấu phẩy) và HASURA_ADMIN_SECRET, giá trị mặc định cũ khi PKI_MASTER_KEY còn trống. Chỉ để ĐỌC; ghi mới luôn dùng PKI_MASTER_KEY. */
const legacySecrets = () => [...(process.env.PKI_MASTER_KEY_PREVIOUS ?? '').split(','), process.env.HASURA_ADMIN_SECRET]
  .map((x) => (x ?? '').trim()).filter((x) => x && x !== process.env.PKI_MASTER_KEY)
const CA_YEARS = 10
const LEAF_YEARS = 1
const LEAF_RENEW_MS = 30 * 86_400_000 // chứng thư người ký còn dưới 30 ngày thì cấp lại ở lần ký kế tiếp
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const EC = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }
const UID = '0.9.2342.19200300.100.1.1'

/** Dựng chứng thư X.509 v3 ký ECDSA-SHA256. issuer: Name lấy từ chứng thư CA (giữ đúng từng byte), không có thì tự ký. */
async function buildCert({ subject, keys, isCa, signerKey, issuer, notBefore, notAfter, dns }) {
  const { KeyUsageFlags: U } = x509
  // CA: keyCertSign, cRLSign; người ký: digitalSignature, nonRepudiation; máy chủ TLS (có dns): digitalSignature
  const usage = isCa ? U.keyCertSign | U.cRLSign : dns ? U.digitalSignature : U.digitalSignature | U.nonRepudiation
  const extensions = [new x509.BasicConstraintsExtension(isCa, undefined, true), new x509.KeyUsagesExtension(usage, true)]
  // Máy chủ TLS: tên máy (dNSName) và địa chỉ IPv4 (iPAddress) trong subjectAltName, mục đích serverAuth.
  if (dns) extensions.push(
    new x509.SubjectAlternativeNameExtension(dns.map((h) => ({ type: /^\d+\.\d+\.\d+\.\d+$/.test(h) ? 'ip' : 'dns', value: h }))),
    new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]))
  const cert = await x509.X509CertificateGenerator.create({
    serialNumber: randomBytes(16).toString('hex'), subject, issuer: issuer ?? subject, notBefore, notAfter,
    publicKey: keys.publicKey, signingKey: signerKey ?? keys.privateKey, signingAlgorithm: EC, extensions,
  }, webcrypto)
  return { certPem: cert.toString('pem') + '\n', keyPem: createPrivateKey({ key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)), format: 'der', type: 'pkcs8' }).export({ type: 'pkcs8', format: 'pem' }) }
}
const keyPair = () => webcrypto.subtle.generateKey(EC, true, ['sign', 'verify'])
/** Khóa riêng của CA (PEM PKCS#8 trong CSDL) và tên chủ thể của CA để làm tên người cấp. */
const caSigner = async (ca) => ({
  signerKey: await webcrypto.subtle.importKey('pkcs8', createPrivateKey(ca.keyPem).export({ type: 'pkcs8', format: 'der' }), EC, false, ['sign']),
  issuer: new x509.X509Certificate(ca.certPem).subjectName,
})

// ---- Khóa riêng mã hóa khi lưu ----
export function encryptKey(privatePem, secret = MASTER()) {
  const salt = randomBytes(16); const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', scryptSync(secret, salt, 32), iv)
  const body = Buffer.concat([cipher.update(privatePem, 'utf8'), cipher.final()])
  return ['v1', salt, iv, cipher.getAuthTag(), body].map((p) => (Buffer.isBuffer(p) ? p.toString('base64') : p)).join(':')
}
export function decryptKey(stored, secret = MASTER()) {
  const [v, salt, iv, tag, body] = stored.split(':')
  if (v !== 'v1') throw new Error('Định dạng khóa lạ')
  const decipher = createDecipheriv('aes-256-gcm', scryptSync(secret, Buffer.from(salt, 'base64'), 32), Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8')
}

/** Giải mã khóa đã lưu bằng khóa chủ hiện tại; không được thì thử các khóa cũ (dòng lưu trước khi có PKI_MASTER_KEY riêng). */
export function decryptStored(stored) {
  try {
    return decryptKey(stored)
  } catch (err) {
    for (const secret of legacySecrets()) { try { return decryptKey(stored, secret) } catch { /* thử khóa kế */ } }
    throw err
  }
}

const years = (n, from = new Date()) => { const d = new Date(from); d.setUTCFullYear(d.getUTCFullYear() + n); return d }
export const fingerprint = (certPem) => new X509Certificate(certPem).fingerprint256.replaceAll(':', '').toLowerCase()

// Tên chủ thể của CA chỉ dùng mã tổ chức (không đổi). Người ký: O = tổ chức, UID = mã người dùng, CN = họ tên.
const caName = (org) => [{ O: [org] }, { CN: [`DX-Lab CA ${org}`] }]

export async function newCa(org, now = new Date()) {
  return buildCert({ subject: caName(org), keys: await keyPair(), isCa: true, notBefore: new Date(now - 60_000), notAfter: years(CA_YEARS, now) })
}
export async function newLeaf(ca, org, actorId, actorName, now = new Date()) {
  return buildCert({ subject: [{ O: [org] }, { [UID]: [actorId] }, { CN: [actorName || actorId] }], keys: await keyPair(), isCa: false,
    ...(await caSigner(ca)), notBefore: new Date(now - 60_000), notAfter: years(LEAF_YEARS, now) })
}

// ---- Kho khóa và chứng thư trong CSDL ----
/** Chứng thư máy chủ TLS do CA `ca` cấp cho các tên máy, địa chỉ trong `dns` (dùng cho NATS: natscert.js). */
export async function newServerCert(ca, org, dns, now = new Date()) {
  return buildCert({ subject: [{ O: [org] }, { CN: [dns[0]] }], keys: await keyPair(), isCa: false, ...(await caSigner(ca)),
    notBefore: new Date(now - 60_000), notAfter: years(LEAF_YEARS * 5, now), dns })
}

// Bảng pki_key chỉ thêm (trigger cấm sửa, xóa) nên cấp lại chứng thư là thêm dòng mới 'user:<tổ chức>:<mã>#<số thứ tự>'; dòng cũ giữ nguyên
// để kiểm các chữ ký cũ. Dòng mới nhất (created_at lớn nhất) là chứng thư đang dùng. Lưu trữ gói trong `store` để kiểm thử thay được.
export const store = {
  /** Dòng mới nhất của subject (kể cả các bản cấp lại), hoặc null. */
  async latest(subject) {
    const row = (await sql(`SELECT cert_pem, key_enc FROM pki_key WHERE subject = ${lit(subject)} OR starts_with(subject, ${lit(`${subject}#`)}) ORDER BY created_at DESC, subject DESC LIMIT 1`))[0]
    return row ? { certPem: row[0], keyEnc: row[1] } : null
  },
  /** Chỉ chứng thư công khai của subject (không đụng tới cột khóa riêng), hoặc null. */
  async cert(subject) {
    return (await sql(`SELECT cert_pem FROM pki_key WHERE subject = ${lit(subject)}`))[0]?.[0] ?? null
  },
  async renewals(subject) {
    return Number((await sql(`SELECT count(*) FROM pki_key WHERE starts_with(subject, ${lit(`${subject}#`)})`))[0][0])
  },
  async insert(subject, org, kind, certPem, keyEnc) {
    await sql(`INSERT INTO pki_key (subject, org_id, kind, cert_pem, key_enc) VALUES (${lit(subject)}, ${lit(org)}, ${lit(kind)}, ${lit(certPem)}, ${lit(keyEnc)}) ON CONFLICT DO NOTHING`)
  },
}
async function loadKey(subject) {
  const row = await store.latest(subject)
  return row ? { certPem: row.certPem, keyPem: decryptStored(row.keyEnc) } : null
}
async function storeKey(subject, org, kind, k, base = subject) {
  // Hai tiến trình cùng lần ký đầu tiên (hay cùng lần cấp lại): bên đến sau không ghi đè, rồi dùng bản của bên đến trước.
  await store.insert(subject, org, kind, k.certPem, encryptKey(k.keyPem))
  return loadKey(base)
}
export async function ensureCa(org) {
  return (await loadKey(`ca:${org}`)) ?? storeKey(`ca:${org}`, org, 'ca', await newCa(org))
}
/** Khóa ký mốc neo chuỗi băm (anchor.js): một CA riêng của nền tảng (subject `anchor`), không trùng CA của tổ chức nào,
 *  để khóa ký chữ ký người duyệt không ký được mốc neo và ngược lại. */
export async function ensureAnchorKey() {
  return (await loadKey('anchor')) ?? storeKey('anchor', 'default', 'ca', await newCa('anchor'))
}
/** Chứng thư người ký đang dùng; sắp hết hạn (dưới 30 ngày) hoặc đã hết thì cấp lại (thêm dòng mới, giữ dòng cũ). */
export async function ensureLeaf(org, actorId, actorName, now = Date.now()) {
  const base = `user:${org}:${actorId}`
  const have = await loadKey(base)
  if (have && Date.parse(new X509Certificate(have.certPem).validTo) > now + LEAF_RENEW_MS) return have
  const ca = await ensureCa(org)
  const k = await newLeaf(ca, org, actorId, actorName, new Date(now))
  return storeKey(have ? `${base}#${(await store.renewals(base)) + 1}` : base, org, 'user', k, base)
}

// ---- Ký và kiểm ----
/** Bản tóm tắt chuẩn hóa của một hành động duyệt: thứ tự khóa cố định, nên ký và kiểm luôn trên đúng một chuỗi. */
export function canonicalPayload(ev, dataSha256) {
  return JSON.stringify({
    v: 1, event: Number(ev.id), submission: ev.submission_id, step: ev.step_key, action: ev.action, note: ev.note ?? '',
    actor: ev.actor_id, at: new Date(ev.created_at).toISOString(), data: dataSha256,
  })
}
export const signPayload = (payload, keyPem) => sign('sha256', Buffer.from(payload), { key: createPrivateKey(keyPem), dsaEncoding: 'der' }).toString('base64')

/** Kiểm một chữ ký: chứng thư do CA cấp, chữ ký đúng với khóa công khai trong chứng thư, và lúc ký chứng thư còn hiệu lực. */
export function verifySignature({ payload, signature, certPem, caPem, signedAt }) {
  try {
    const cert = new X509Certificate(certPem)
    const ca = new X509Certificate(caPem)
    if (!ca.ca) return { valid: false, reason: 'Chứng thư gốc không phải CA' }
    if (!cert.checkIssued(ca) || !cert.verify(ca.publicKey)) return { valid: false, reason: 'Chứng thư người ký không do CA của tổ chức cấp' }
    const at = new Date(signedAt).getTime()
    if (at < Date.parse(cert.validFrom) || at > Date.parse(cert.validTo)) return { valid: false, reason: 'Lúc ký chứng thư không còn hiệu lực' }
    if (!verify('sha256', Buffer.from(payload), { key: createPublicKey(certPem), dsaEncoding: 'der' }, Buffer.from(signature, 'base64'))) return { valid: false, reason: 'Chữ ký không khớp nội dung' }
    return { valid: true }
  } catch (err) {
    return { valid: false, reason: `Chữ ký hoặc chứng thư hỏng: ${err.message}` }
  }
}

/** Ký một sự kiện duyệt của người (không ký sự kiện của AI). Chạy lại an toàn: đã ký rồi thì bỏ qua. */
export async function signEvent(ev) {
  if (ev.actor_id === 'ai') return null
  const done = await sql(`SELECT 1 FROM event_signature WHERE event_id = ${Number(ev.id)}`)
  if (done.length) return null
  const sub = (await sql(`SELECT org_id, sha256(convert_to(data::text, 'UTF8')) FROM submission WHERE id = ${lit(ev.submission_id)}`))[0]
  if (!sub) throw new Error(`Không thấy hồ sơ ${ev.submission_id}`)
  const [org, dataHex] = [sub[0], sub[1].replace(/^\\x/, '')]
  const leaf = await ensureLeaf(org, ev.actor_id, ev.actor_name)
  const payload = canonicalPayload(ev, dataHex)
  await sql(`INSERT INTO event_signature (event_id, org_id, payload, signature, cert_pem, cert_fingerprint) VALUES (${Number(ev.id)}, ${lit(org)}, ${lit(payload)}, ${lit(signPayload(payload, leaf.keyPem))}, ${lit(leaf.certPem)}, ${lit(fingerprint(leaf.certPem))}) ON CONFLICT DO NOTHING`)
  return { event: ev.id }
}

// ---- API ----
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

async function verifySubmission(req, submissionId) {
  if (!UUID.test(submissionId ?? '')) throw new HttpError(400, 'Mã hồ sơ không hợp lệ')
  // Đọc bằng quyền của người gọi: chỉ chữ ký của những sự kiện họ được xem mới trả về.
  const data = await asUser(req, 'query($s: uuid!) { submission_event(where: {submission_id: {_eq: $s}}, order_by: {id: asc}) { id actor_name action step_key signature { payload signature cert_pem cert_fingerprint signed_at } } }', { s: submissionId })
  const org = orgOf(req)
  const ca = await loadKey(`ca:${org}`)
  return data.submission_event.map((e) => {
    const base = { event: Number(e.id), step: e.step_key, action: e.action, actor: e.actor_name }
    if (!e.signature) return { ...base, signed: false }
    const s = e.signature
    const result = ca ? verifySignature({ payload: s.payload, signature: s.signature, certPem: s.cert_pem, caPem: ca.certPem, signedAt: s.signed_at }) : { valid: false, reason: 'Tổ chức chưa có CA' }
    return { ...base, signed: true, fingerprint: s.cert_fingerprint, signed_at: s.signed_at, ...result }
  })
}

export async function handlePki(req, res) {
  try {
    const url = new URL(req.url, 'http://x')
    if (!claimsOf(req).sub) throw new HttpError(401, 'Thiếu thông tin đăng nhập')
    if (req.method === 'GET' && url.pathname === '/signatures/verify') return json(res, 200, await verifySubmission(req, url.searchParams.get('submission')))
    if (req.method === 'GET' && url.pathname === '/pki/ca') {
      // Chỉ đọc chứng thư công khai: không tạo CA, không giải mã khóa riêng. CA được tạo ở lần ký đầu tiên của tổ chức (signEvent).
      const certPem = await store.cert(`ca:${orgOf(req)}`)
      if (!certPem) throw new HttpError(404, 'Tổ chức chưa có CA (CA được tạo ở lần ký số đầu tiên)')
      return res.writeHead(200, { 'content-type': 'application/x-pem-file', 'content-disposition': 'attachment; filename="ca.pem"' }).end(certPem)
    }
    throw new HttpError(404, 'Không tìm thấy')
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err)
    const status = err instanceof HttpError ? err.status : 500
    json(res, status, { message: status === 500 ? 'Lỗi máy chủ' : err.message })
  }
}
