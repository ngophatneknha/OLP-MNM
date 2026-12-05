// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Chữ ký số cho phê duyệt (PKI phần mềm): chứng thư X.509 dựng bằng thư viện @peculiar/x509 (MIT), ký và kiểm bằng node:crypto.
//  - Mỗi tổ chức có một CA riêng (chứng thư X.509 tự ký, khóa ECDSA P-256).
//  - Mỗi người duyệt có chứng thư riêng do CA của tổ chức cấp ở lần ký đầu tiên (hiệu lực 1 năm).
//  - Mỗi hành động duyệt/từ chối được ký ECDSA-SHA256 trên bản tóm tắt chuẩn hóa (hồ sơ, bước, hành động, ghi chú, người ký, mã băm dữ liệu hồ sơ).
//  - GET /signatures/verify?submission=<id> kiểm từng chữ ký theo chuỗi chứng thư tới CA; GET /pki/ca tải chứng thư CA của tổ chức mình.
// Nơi giữ khóa riêng:
//  - Mặc định (PKI phần mềm): khóa nằm trong CSDL, mã hóa AES-256-GCM bằng khóa chủ PKI_MASTER_KEY (bắt buộc, khác HASURA_ADMIN_SECRET).
//  - Bật HSM (HSM_URL, profile hsm, hsm.js): khóa CA, khóa người ký và khóa ký mốc neo sinh NGAY TRONG token PKCS#11, không xuất được;
//    CSDL chỉ giữ chứng thư công khai và nhãn khóa (key_enc = 'hsm:<nhãn>'). Khóa phần mềm có sẵn từ trước được thay dần: lần dùng kế
//    tiếp cấp CA, chứng thư người ký, khóa neo mới trong HSM (dòng mới '#<số>'), dòng cũ giữ lại để kiểm các chữ ký cũ.
// Thu hồi: giám đốc thu hồi chứng thư của một người trong tổ chức (POST /pki/revoke); GET /pki/crl trả danh sách thu hồi (CRL X.509 v2)
// do CA của tổ chức ký; chữ ký làm sau lúc thu hồi bị coi là không hợp lệ, lần ký kế tiếp người đó được cấp chứng thư mới.
// shortcut: ký thay người dùng ngay tại máy chủ sau khi họ đăng nhập và duyệt; chưa có dấu thời gian của
// bên thứ ba; HSM mặc định là SoftHSM2 (phần mềm). Cần giá trị pháp lý thì ký ở thiết bị người dùng, dùng HSM phần cứng và CA được cấp phép.
import { createPrivateKey, createPublicKey, randomBytes, scryptSync, createCipheriv, createDecipheriv, sign, verify, X509Certificate, webcrypto } from 'node:crypto'
import 'reflect-metadata' // tsyringe (bên trong @peculiar/x509) cần
import * as x509 from '@peculiar/x509'
import { HttpError, asUser } from './files.js'
import { claimsOf, orgOf, rolesOf } from './cold.js'
import { sql, lit } from './db.js'
import { hsmEnabled, hsmCreateKey, hsmSign, hsmKey, hsmCrypto, p1363ToDer } from './hsm.js'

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
  // keys.hsm: khóa riêng nằm trong HSM (publicKey là SPKI DER), ký bằng hsmKey; còn lại là cặp CryptoKey phần mềm.
  const ownKey = keys.hsm ? hsmKey(keys.hsm) : keys.privateKey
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
    publicKey: keys.publicKey, signingKey: signerKey ?? ownKey, signingAlgorithm: EC, extensions,
  }, hsmCrypto)
  if (keys.hsm) return { certPem: cert.toString('pem') + '\n', hsm: keys.hsm }
  return { certPem: cert.toString('pem') + '\n', keyPem: createPrivateKey({ key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)), format: 'der', type: 'pkcs8' }).export({ type: 'pkcs8', format: 'pem' }) }
}
/** Cặp khóa mới: trong HSM (nhãn `label`) khi bật HSM và có nhãn, không thì phần mềm (chứng thư TLS của NATS luôn phần mềm). */
const keyPair = async (label) => (label && hsmEnabled() ? { publicKey: await hsmCreateKey(label), hsm: label } : webcrypto.subtle.generateKey(EC, true, ['sign', 'verify']))
/** Khóa riêng của CA (trong HSM, hoặc PEM PKCS#8 trong CSDL) và tên chủ thể của CA để làm tên người cấp. */
const caSigner = async (ca) => ({
  signerKey: ca.hsm ? hsmKey(ca.hsm) : await webcrypto.subtle.importKey('pkcs8', createPrivateKey(ca.keyPem).export({ type: 'pkcs8', format: 'der' }), EC, false, ['sign']),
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

export async function newCa(org, now = new Date(), label = null, backdateMs = 60_000) {
  return buildCert({ subject: caName(org), keys: await keyPair(label), isCa: true, notBefore: new Date(now - backdateMs), notAfter: years(CA_YEARS, now) })
}
export async function newLeaf(ca, org, actorId, actorName, now = new Date(), label = null) {
  return buildCert({ subject: [{ O: [org] }, { [UID]: [actorId] }, { CN: [actorName || actorId] }], keys: await keyPair(label), isCa: false,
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
  /** Chỉ chứng thư công khai mới nhất của subject (kể cả bản cấp lại; không đụng tới cột khóa riêng), hoặc null. */
  async cert(subject) {
    return (await sql(`SELECT cert_pem FROM pki_key WHERE subject = ${lit(subject)} OR starts_with(subject, ${lit(`${subject}#`)}) ORDER BY created_at DESC, subject DESC LIMIT 1`))[0]?.[0] ?? null
  },
  /** Mọi chứng thư của subject (bản đầu và các bản cấp lại), cũ trước mới sau. */
  async certs(subject) {
    return (await sql(`SELECT cert_pem FROM pki_key WHERE subject = ${lit(subject)} OR starts_with(subject, ${lit(`${subject}#`)}) ORDER BY created_at, subject`)).map((r) => r[0])
  },
  async renewals(subject) {
    return Number((await sql(`SELECT count(*) FROM pki_key WHERE starts_with(subject, ${lit(`${subject}#`)})`))[0][0])
  },
  /** Các chứng thư đã thu hồi của tổ chức: số sê-ri, lý do, lúc thu hồi (ms), dấu vân tay CA cấp. */
  async revocations(org) {
    return (await sql(`SELECT serial, reason, (extract(epoch FROM revoked_at) * 1000)::bigint, issuer_fp FROM pki_revocation WHERE org_id = ${lit(org)} ORDER BY revoked_at, serial`))
      .map(([serial, reason, at, issuer]) => ({ serial, reason, at: Number(at), issuer }))
  },
  async revoke(r) {
    await sql(`INSERT INTO pki_revocation (serial, org_id, subject, issuer_fp, reason, revoked_by) VALUES (${lit(r.serial)}, ${lit(r.org)}, ${lit(r.subject)}, ${lit(r.issuer)}, ${lit(r.reason)}, ${lit(r.by)}) ON CONFLICT DO NOTHING`)
  },
  async isRevoked(serial) {
    return (await sql(`SELECT 1 FROM pki_revocation WHERE serial = ${lit(serial)}`)).length > 0
  },
  async insert(subject, org, kind, certPem, keyEnc) {
    await sql(`INSERT INTO pki_key (subject, org_id, kind, cert_pem, key_enc) VALUES (${lit(subject)}, ${lit(org)}, ${lit(kind)}, ${lit(certPem)}, ${lit(keyEnc)}) ON CONFLICT DO NOTHING`)
  },
}
const HSM_PREFIX = 'hsm:'
async function loadKey(subject) {
  const row = await store.latest(subject)
  if (!row) return null
  if (row.keyEnc.startsWith(HSM_PREFIX)) return { certPem: row.certPem, hsm: row.keyEnc.slice(HSM_PREFIX.length) }
  return { certPem: row.certPem, keyPem: decryptStored(row.keyEnc) }
}
async function storeKey(subject, org, kind, k, base = subject) {
  // Hai tiến trình cùng lần ký đầu tiên (hay cùng lần cấp lại): bên đến sau không ghi đè, rồi dùng bản của bên đến trước.
  await store.insert(subject, org, kind, k.certPem, k.hsm ? `${HSM_PREFIX}${k.hsm}` : encryptKey(k.keyPem))
  return loadKey(base)
}
/** Tên dòng cho bản mới của `base`: bản đầu là chính `base`, các bản sau `base#<số>`. Cũng là nhãn khóa trong HSM (duy nhất). */
const nextSubject = async (base, have) => (have ? `${base}#${(await store.renewals(base)) + 1}` : base)
/** Đang bật HSM mà khóa hiện tại còn là khóa phần mềm: thay bằng khóa mới trong HSM. */
const needsHsm = (k) => hsmEnabled() && !k.hsm

/** CA của tổ chức; bật HSM mà CA còn là khóa phần mềm thì cấp CA mới trong HSM (CA cũ giữ lại để kiểm chữ ký cũ). */
export async function ensureCa(org) {
  const base = `ca:${org}`
  const have = await loadKey(base)
  if (have && !needsHsm(have)) return have
  const subject = await nextSubject(base, have)
  return storeKey(subject, org, 'ca', await newCa(org, new Date(), subject), base)
}
/** Khóa ký mốc neo chuỗi băm (anchor.js): một CA riêng của nền tảng (subject `anchor`), không trùng CA của tổ chức nào,
 *  để khóa ký chữ ký người duyệt không ký được mốc neo và ngược lại. Bật HSM thì thay khóa phần mềm như ensureCa. */
export async function ensureAnchorKey() {
  const have = await loadKey('anchor')
  if (have && !needsHsm(have)) return have
  const subject = await nextSubject('anchor', have)
  // Khóa thay thế có hiệu lực từ đúng lúc thay (không lùi giờ): mốc ký bằng khóa cũ chỉ hợp lệ nếu ghi trước lúc này (anchor.js).
  return storeKey(subject, 'default', 'ca', await newCa('anchor', new Date(), subject, have ? 0 : 60_000), 'anchor')
}
/** Mọi chứng thư khóa neo, cũ trước mới sau (mốc cũ ký bằng khóa trước khi thay vẫn kiểm được). */
export const anchorCerts = () => store.certs('anchor')
/** Mọi chứng thư CA của tổ chức (kể cả CA cũ trước khi chuyển sang HSM). */
export const caCerts = (org) => store.certs(`ca:${org}`)

/** Chứng thư do CA này cấp thật. CA cũ và CA mới (sau khi chuyển sang HSM) cùng tên, mà checkIssued chỉ so tên: kiểm cả chữ ký. */
export function issuedBy(certPem, caPem) {
  try {
    const cert = new X509Certificate(certPem), ca = new X509Certificate(caPem)
    return cert.checkIssued(ca) && cert.verify(ca.publicKey)
  } catch { return false }
}
/** CA (trong danh sách các CA của tổ chức) đã cấp chứng thư này, hoặc undefined. */
export const issuerAmong = (certPem, cas) => cas.find((c) => issuedBy(certPem, c))
/** Chứng thư người ký đang dùng; sắp hết hạn (dưới 30 ngày) hoặc đã hết thì cấp lại (thêm dòng mới, giữ dòng cũ). */
export async function ensureLeaf(org, actorId, actorName, now = Date.now()) {
  const base = `user:${org}:${actorId}`
  const have = await loadKey(base)
  const ca = await ensureCa(org)
  // Còn hạn, đúng nơi giữ khóa (HSM khi bật) và do CA hiện tại cấp thì dùng tiếp; không thì cấp lại (thêm dòng mới, giữ dòng cũ).
  if (have && !needsHsm(have) && Date.parse(new X509Certificate(have.certPem).validTo) > now + LEAF_RENEW_MS
    && issuedBy(have.certPem, ca.certPem) && !(await store.isRevoked(serialOf(have.certPem)))) return have
  const subject = await nextSubject(base, have)
  return storeKey(subject, org, 'user', await newLeaf(ca, org, actorId, actorName, new Date(now), subject), base)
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
/** Ký ECDSA-SHA256 (DER, base64) bằng khóa đã nạp: trong HSM nếu khóa nằm ở đó, không thì khóa phần mềm. */
export async function signWith(key, payload) {
  if (key.hsm) return p1363ToDer(await hsmSign(key.hsm, Buffer.from(payload))).toString('base64')
  return signPayload(payload, key.keyPem)
}

/** Kiểm một chữ ký: chứng thư do CA cấp, chữ ký đúng với khóa công khai trong chứng thư, lúc ký chứng thư còn hiệu lực và chưa bị
 *  thu hồi (`revokedAt`: lúc thu hồi, ms; chữ ký làm TRƯỚC lúc thu hồi vẫn hợp lệ). */
export function verifySignature({ payload, signature, certPem, caPem, signedAt, revokedAt = null }) {
  try {
    const cert = new X509Certificate(certPem)
    const ca = new X509Certificate(caPem)
    if (!ca.ca) return { valid: false, reason: 'Chứng thư gốc không phải CA' }
    if (!cert.checkIssued(ca) || !cert.verify(ca.publicKey)) return { valid: false, reason: 'Chứng thư người ký không do CA của tổ chức cấp' }
    const at = new Date(signedAt).getTime()
    if (at < Date.parse(cert.validFrom) || at > Date.parse(cert.validTo)) return { valid: false, reason: 'Lúc ký chứng thư không còn hiệu lực' }
    if (revokedAt !== null && at >= revokedAt) return { valid: false, reason: `Chứng thư đã bị thu hồi lúc ${new Date(revokedAt).toISOString()}, trước khi ký` }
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
  await sql(`INSERT INTO event_signature (event_id, org_id, payload, signature, cert_pem, cert_fingerprint) VALUES (${Number(ev.id)}, ${lit(org)}, ${lit(payload)}, ${lit(await signWith(leaf, payload))}, ${lit(leaf.certPem)}, ${lit(fingerprint(leaf.certPem))}) ON CONFLICT DO NOTHING`)
  return { event: ev.id }
}

// ---- Thu hồi chứng thư và CRL ----
/** Số sê-ri chứng thư: hex thường, bỏ số 0 ở đầu (cùng một dạng cho node:crypto, @peculiar/x509 và cột pki_revocation.serial). */
export const serialOf = (certPem) => new X509Certificate(certPem).serialNumber.toLowerCase().replace(/^0+(?=.)/, '')
// Mã lý do theo RFC 5280 mục 5.3.1 (X509CrlReason).
export const REVOKE_REASONS = { unspecified: 0, keyCompromise: 1, affiliationChanged: 3, superseded: 4, cessationOfOperation: 5, privilegeWithdrawn: 9 }

/** Thu hồi mọi chứng thư người ký (cả các bản cấp lại) của `userId` trong tổ chức `org`. Trả số chứng thư mới bị thu hồi. */
export async function revokeUser(org, userId, reason, by) {
  if (!(reason in REVOKE_REASONS)) throw new HttpError(400, `Lý do thu hồi phải là một trong: ${Object.keys(REVOKE_REASONS).join(', ')}`)
  const certs = await store.certs(`user:${org}:${userId}`)
  if (!certs.length) throw new HttpError(404, 'Người này chưa có chứng thư ký số trong tổ chức')
  const cas = await caCerts(org)
  const done = new Set((await store.revocations(org)).map((r) => r.serial))
  const fresh = certs.filter((c) => !done.has(serialOf(c)))
  for (const c of fresh) {
    const ca = issuerAmong(c, cas)
    if (!ca) continue
    await store.revoke({ serial: serialOf(c), org, subject: `user:${org}:${userId}`, issuer: fingerprint(ca), reason, by })
  }
  return { revoked: fresh.length, serials: fresh.map(serialOf) }
}

/** CRL X.509 v2 của CA hiện tại của tổ chức (ký bằng khóa CA, trong HSM nếu khóa ở đó), hiệu lực 1 ngày. null nếu chưa có CA. */
export async function crlFor(org, now = new Date()) {
  const ca = await loadKey(`ca:${org}`)
  if (!ca) return null
  const fp = fingerprint(ca.certPem)
  const rows = (await store.revocations(org)).filter((r) => r.issuer === fp)
  const { signerKey, issuer } = await caSigner(ca)
  // RFC 5280 mục 5.2: CRL phải có số thứ tự tăng dần (cRLNumber, lấy theo giây) và mã khóa của CA cấp (authorityKeyIdentifier).
  const hex = Math.floor(now.getTime() / 1000).toString(16)
  const number = Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex') // số dương, mã hóa DER tối giản (byte đầu < 0x80 với số giây hiện nay)
  const extensions = [
    new x509.Extension('2.5.29.20', false, Buffer.concat([Buffer.from([0x02, number.length]), number])),
    await x509.AuthorityKeyIdentifierExtension.create(new x509.X509Certificate(ca.certPem).publicKey, false, hsmCrypto),
  ]
  const crl = await x509.X509CrlGenerator.create({
    issuer, thisUpdate: now, nextUpdate: new Date(now.getTime() + 86_400_000), signingAlgorithm: EC, signingKey: signerKey, extensions,
    entries: rows.map((r) => ({ serialNumber: r.serial.length % 2 ? `0${r.serial}` : r.serial, revocationDate: new Date(r.at), reason: REVOKE_REASONS[r.reason] })),
  }, hsmCrypto)
  // Nhãn PEM chuẩn của CRL là "X509 CRL" (RFC 7468 mục 6), OpenSSL không đọc nhãn "CRL".
  return crl.toString('pem').replace(/-----(BEGIN|END) CRL-----/g, '-----$1 X509 CRL-----') + '\n'
}

async function readJson(req, max = 16 * 1024) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > max) throw new HttpError(413, 'Nội dung quá lớn')
  }
  try { return JSON.parse(body) } catch { throw new HttpError(400, 'Nội dung không phải JSON hợp lệ') }
}

// ---- API ----
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

async function verifySubmission(req, submissionId) {
  if (!UUID.test(submissionId ?? '')) throw new HttpError(400, 'Mã hồ sơ không hợp lệ')
  // Đọc bằng quyền của người gọi: chỉ chữ ký của những sự kiện họ được xem mới trả về.
  const data = await asUser(req, 'query($s: uuid!) { submission_event(where: {submission_id: {_eq: $s}}, order_by: {id: asc}) { id actor_name action step_key signature { payload signature cert_pem cert_fingerprint signed_at } } }', { s: submissionId })
  const org = orgOf(req)
  const cas = await caCerts(org) // mọi CA của tổ chức: chữ ký cũ có thể do CA trước khi chuyển sang HSM cấp
  const issuerOf = (certPem) => issuerAmong(certPem, cas) ?? cas.at(-1)
  const revoked = new Map((await store.revocations(org)).map((r) => [r.serial, r.at]))
  return data.submission_event.map((e) => {
    const base = { event: Number(e.id), step: e.step_key, action: e.action, actor: e.actor_name }
    if (!e.signature) return { ...base, signed: false }
    const s = e.signature
    const result = cas.length ? verifySignature({ payload: s.payload, signature: s.signature, certPem: s.cert_pem, caPem: issuerOf(s.cert_pem), signedAt: s.signed_at, revokedAt: revoked.get(serialOf(s.cert_pem)) ?? null }) : { valid: false, reason: 'Tổ chức chưa có CA' }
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
    if (req.method === 'GET' && url.pathname === '/pki/crl') {
      const crl = await crlFor(orgOf(req))
      if (!crl) throw new HttpError(404, 'Tổ chức chưa có CA (CA được tạo ở lần ký số đầu tiên)')
      return res.writeHead(200, { 'content-type': 'application/x-pem-file', 'content-disposition': 'attachment; filename="crl.pem"' }).end(crl)
    }
    if (req.method === 'POST' && url.pathname === '/pki/revoke') {
      if (!rolesOf(req).includes('director')) throw new HttpError(403, 'Chỉ giám đốc thu hồi chứng thư của tổ chức')
      const b = await readJson(req)
      if (typeof b?.user_id !== 'string' || !UUID.test(b.user_id)) throw new HttpError(400, 'user_id phải là mã người dùng (UUID)')
      return json(res, 200, await revokeUser(orgOf(req), b.user_id, b.reason ?? 'unspecified', String(claimsOf(req).sub)))
    }
    throw new HttpError(404, 'Không tìm thấy')
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err)
    const status = err instanceof HttpError ? err.status : 500
    json(res, status, { message: status === 500 ? 'Lỗi máy chủ' : err.message })
  }
}
