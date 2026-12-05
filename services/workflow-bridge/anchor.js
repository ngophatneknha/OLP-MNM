// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Mốc neo cho các chuỗi băm (cùng ý với "signed tree head" của Certificate Transparency, RFC 6962).
// Vấn đề: chuỗi băm (audit_log, sổ cái kho lạnh) chỉ lộ dòng bị sửa hay bị chèn ở giữa. Người có quyền siêu quản trị CSDL sửa một dòng
// rồi tính lại mọi mã băm phía sau, hoặc xóa mấy dòng CUỐI, thì phần còn lại vẫn khớp nhau; xóa vài sự kiện duyệt (submission_event) cũng vậy.
// Cách làm: mỗi ANCHOR_INTERVAL_S giây (mặc định 60; có thay đổi mới neo, ít nhất mỗi ngày một lần), bridge ghi "đầu chuỗi" lúc đó
// (mã dòng cuối, mã băm của nó và số dòng của từng chuỗi), ký số bằng khóa neo riêng (pki.js: ensureAnchorKey, khóa nằm trong CSDL nhưng
// mã hóa bằng PKI_MASTER_KEY mà CSDL không có), rồi cất ra NGOÀI CSDL:
//   - kho S3 riêng cho mốc neo (ANCHOR_S3_*; mặc định bucket dxlab-anchor), mỗi mốc là MỘT đối tượng theo thời gian, không ghi đè, và
//   - bản sao thứ hai ở stream NATS JetStream DX_ANCHOR đặt cấm xóa, cấm dọn (deny_delete, deny_purge) khi bật profile stream,
//   - bản thứ ba trong bảng chain_anchor để tra cứu nhanh (bản này không được tin: kẻ sửa CSDL sửa được nó).
// Mỗi mốc ghi mã băm của mốc trước, nên /audit/verify kiểm cả chuỗi các mốc gần đây, không chỉ mốc cuối: xóa hay thay một mốc ở giữa làm đứt chuỗi.
// Trước khi neo, bridge so CSDL với mốc mới nhất ở ngoài: chuỗi phải nối dài mốc cũ (dòng đã neo còn nguyên, không ít dòng hơn).
// Không khớp thì mốc mới ghi thêm một "sự cố" và mang theo mãi về sau; chỉ giám đốc tổ chức default xác nhận được (ghi tên người xác nhận),
// để kẻ xóa dòng không thể chờ mốc sau "rửa" dấu vết. GET /audit/verify đọc mốc ở ngoài, kiểm chữ ký, so chéo các nơi cất và so với CSDL.
// Giới hạn còn lại:
//   - thay đổi sau mốc cuối (tối đa một chu kỳ) chưa được neo;
//   - ai giữ cùng lúc khóa CSDL, khóa S3 của kho mốc neo và quyền quản trị NATS trên cùng một máy thì vẫn xóa được hết, và nếu lấy luôn
//     được PKI_MASTER_KEY thì ký lại được cả mốc.
// Triển khai thật: đặt kho mốc neo ở MÁY KHÁC (ANCHOR_S3_URL, khóa riêng chỉ bridge có quyền ghi thêm), bật Object Lock (WORM) cho bucket đó,
// và không để một người giữ đủ mọi khóa. Chưa đặt ANCHOR_S3_URL thì mốc nằm cùng kho S3 với dữ liệu: chỉ phòng sửa nhầm, chưa phòng kẻ gian.
import { createHash, createPublicKey, verify, X509Certificate } from 'node:crypto'
import { sql, lit } from './db.js'
import { s3fetch } from './s3.js'
import { ensureAnchorKey, anchorCerts, signWith, fingerprint } from './pki.js'
import { natsConnect, ensureAnchorStream, publishAnchor, lastAnchorMessage } from './stream.js'

const env = process.env
const INTERVAL_S = Number(env.ANCHOR_INTERVAL_S ?? 60)
const HEARTBEAT_MS = 24 * 3600 * 1000
const BUCKET = env.ANCHOR_S3_BUCKET || 'dxlab-anchor'
const LOOKBACK_DAYS = 7 // tìm mốc S3 lùi tối đa từng ấy ngày (mốc neo ít nhất mỗi ngày một lần)
const RECENT = 10 // số mốc gần nhất kiểm liên kết mã băm
const GRACE_MS = 15_000 // mốc đang ghi dở (đã lên S3, chưa vào CSDL) không bị coi là lệch
const sha = (s) => createHash('sha256').update(s).digest('hex')
const ORG = /^[a-z][a-z0-9_-]{1,30}$/
const CHAIN = /^(legacy|platform|org:[a-z][a-z0-9_-]{1,30})$/ // tên chuỗi audit_log (11-audit.sql: cột chain)

// Kho S3 riêng cho mốc neo (máy khác, khóa riêng); không đặt ANCHOR_S3_URL thì dùng kho S3 của hệ thống. Đặt URL mà thiếu khóa riêng
// thì báo lỗi, không lặng lẽ dùng khóa của hệ thống gửi sang kho lạ.
function target() {
  if (!env.ANCHOR_S3_URL) return {}
  if (!(env.ANCHOR_S3_ACCESS_KEY && env.ANCHOR_S3_SECRET_KEY)) throw new Error('ANCHOR_S3_URL cần đi kèm ANCHOR_S3_ACCESS_KEY và ANCHOR_S3_SECRET_KEY')
  return { url: env.ANCHOR_S3_URL, accessKey: env.ANCHOR_S3_ACCESS_KEY, secretKey: env.ANCHOR_S3_SECRET_KEY }
}

/** Đầu các chuỗi lúc này. Một câu lệnh nên cùng một ảnh chụp dữ liệu. Mỗi chuỗi của audit_log (mỗi tổ chức một chuỗi, cộng chuỗi nền tảng và
 *  chuỗi legacy của dòng cũ) được ghi tuần tự bằng một khóa tư vấn riêng, nên trong một chuỗi id tăng theo thứ tự commit. */
export async function heads() {
  const [[text]] = await sql(`SELECT json_build_object(
    'audit_log', (SELECT coalesce(json_object_agg(chain, h ORDER BY chain), '{}') FROM (
      SELECT DISTINCT ON (a.chain) a.chain, json_build_object('last_id', a.id, 'hash', a.entry_hash, 'rows', (SELECT count(*) FROM audit_log c WHERE c.chain = a.chain)) h
      FROM audit_log a ORDER BY a.chain, a.id DESC) t),
    'submission_event', (SELECT json_build_object('last_id', max(id), 'rows', count(*)) FROM submission_event HAVING count(*) > 0),
    'cold_archive', (SELECT coalesce(json_object_agg(org_id, h ORDER BY org_id), '{}') FROM (
      SELECT DISTINCT ON (a.org_id) a.org_id, json_build_object('last_seq', a.seq, 'hash', a.entry_hash, 'rows', (SELECT count(*) FROM cold_archive c WHERE c.org_id = a.org_id)) h
      FROM cold_archive a ORDER BY a.org_id, a.seq DESC) t))::text`)
  return JSON.parse(text)
}

/** So CSDL với các đầu chuỗi đã neo: dòng đã neo phải còn và đúng mã băm, số dòng tới đó không được ít đi. Trả danh sách vấn đề. */
export async function check(anchored, at = '') {
  if (!anchored) return []
  const parts = []
  for (const [name, a] of Object.entries(anchored.audit_log ?? {}).filter(([n]) => CHAIN.test(n))) {
    parts.push(`${lit(`audit:${name}`)}, json_build_object('hash', (SELECT entry_hash FROM audit_log WHERE chain = ${lit(name)} AND id = ${Number(a.last_id)}), 'rows', (SELECT count(*) FROM audit_log WHERE chain = ${lit(name)} AND id <= ${Number(a.last_id)}))`)
  }
  const e = anchored.submission_event
  if (e) parts.push(`'submission_event', json_build_object('max', (SELECT max(id) FROM submission_event), 'rows', (SELECT count(*) FROM submission_event WHERE id <= ${Number(e.last_id)}))`)
  const orgs = Object.entries(anchored.cold_archive ?? {}).filter(([org]) => ORG.test(org))
  for (const [org, c] of orgs) {
    parts.push(`${lit(`cold:${org}`)}, json_build_object('hash', (SELECT entry_hash FROM cold_archive WHERE org_id = ${lit(org)} AND seq = ${Number(c.last_seq)}), 'rows', (SELECT count(*) FROM cold_archive WHERE org_id = ${lit(org)} AND seq <= ${Number(c.last_seq)}))`)
  }
  if (!parts.length) return []
  const [[text]] = await sql(`SELECT json_build_object(${parts.join(', ')})::text`)
  return compareHeads(anchored, JSON.parse(text), at)
}

/** So đầu chuỗi đã neo với số liệu đọc lại từ CSDL (dạng do check() truy vấn). Hàm thuần, kiểm thử đơn vị được. */
export function compareHeads(anchored, now, at = '') {
  const when = at ? ` (mốc neo lúc ${at})` : ''
  const problems = []
  const chain = (name, label, id, cur, was) => {
    if (!cur || cur.hash === null) problems.push(`${name}: mất ${label} ${id} đã được neo${when}`)
    else if (cur.hash !== was.hash) problems.push(`${name}: ${label} ${id} bị sửa sau khi neo${when}`)
    const rows = Number(cur?.rows ?? 0)
    if (rows < Number(was.rows)) problems.push(`${name}: mất ${Number(was.rows) - rows} dòng tính tới ${label} ${id}${when}`)
    else if (rows > Number(was.rows)) problems.push(`${name}: có ${rows - Number(was.rows)} dòng chèn thêm vào trước ${label} ${id}${when}`)
  }
  for (const [name, a] of Object.entries(anchored.audit_log ?? {}).filter(([n]) => CHAIN.test(n))) chain(`audit_log (${name})`, 'dòng', a.last_id, now[`audit:${name}`], a)
  const e = anchored.submission_event
  if (e) {
    // Sự kiện duyệt không có khóa tuần tự: giao dịch commit trễ có thể thêm dòng id nhỏ hơn, nên chỉ coi "ít đi" là bất thường.
    const cur = now.submission_event ?? { max: null, rows: 0 }
    if (cur.max === null || Number(cur.max) < Number(e.last_id)) problems.push(`submission_event: mất các sự kiện cuối, mốc neo tới sự kiện ${e.last_id}${when}`)
    else if (Number(cur.rows) < Number(e.rows)) problems.push(`submission_event: mất ${Number(e.rows) - Number(cur.rows)} sự kiện tính tới sự kiện ${e.last_id}${when}`)
  }
  for (const [org, c] of Object.entries(anchored.cold_archive ?? {}).filter(([o]) => ORG.test(o))) chain(`cold_archive (${org})`, 'dòng sổ', c.last_seq, now[`cold:${org}`], c)
  return problems
}

// ---- Nơi cất mốc neo ----
const s3 = (path, opts) => s3fetch(path, { ...opts, target: target() })
let bucketReady = false
async function ensureBucket() {
  if (bucketReady) return
  const res = await s3(`/${BUCKET}`, { method: 'PUT' })
  if (!res.ok && res.status !== 409) throw new Error(`kho mốc neo chưa sẵn sàng (${res.status})`)
  bucketReady = true
}
const dayPrefix = (d) => `anchors/${d.toISOString().slice(0, 10).replaceAll('-', '/')}/`
const keyOf = (at, docSha) => `${dayPrefix(new Date(at))}${at.slice(11).replaceAll(':', '')}-${docSha.slice(0, 16)}.json`
const objectPath = (key) => `/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`

/** Mọi khóa của một ngày, theo thứ tự tăng (S3 liệt kê theo thứ tự khóa, mỗi trang tối đa 1000). */
async function keysOfDay(day) {
  const all = []
  let token = ''
  for (;;) {
    const res = await s3(`/${BUCKET}?list-type=2&prefix=${encodeURIComponent(dayPrefix(day))}${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`)
    if (res.status === 404) return all
    if (!res.ok) throw new Error(`không liệt kê được kho mốc neo (${res.status})`)
    const xml = await res.text()
    all.push(...[...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]))
    const next = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)
    if (!next || !/<IsTruncated>true<\/IsTruncated>/.test(xml)) return all.sort()
    token = next[1]
  }
}
/** Các mốc gần nhất trên S3 (cũ tới mới, tối đa `limit`): tìm từ hôm nay lùi LOOKBACK_DAYS ngày. */
async function recentFromS3(limit = RECENT) {
  const keys = []
  for (let back = 0; back <= LOOKBACK_DAYS && keys.length < limit; back++) keys.unshift(...(await keysOfDay(new Date(Date.now() - back * 86_400_000))))
  const out = []
  for (const key of keys.slice(-limit)) {
    const res = await s3(objectPath(key))
    if (!res.ok) throw new Error(`không đọc được mốc neo ${key} (${res.status})`)
    try { out.push({ source: 's3', ref: key, ...JSON.parse(await res.text()) }) } catch { out.push({ source: 's3', ref: key }) } // đối tượng hỏng: verifyAnchor báo
  }
  return out
}
async function withNats(fn) {
  if (!env.NATS_URL) return null
  const nc = await natsConnect()
  try { await ensureAnchorStream(nc); return await fn(nc) } finally { await nc.close().catch(() => {}) }
}
async function latestFromNats() {
  return withNats(async (nc) => {
    const m = await lastAnchorMessage(nc)
    if (!m) return null
    try { return { source: 'nats', ref: m.seq, ...JSON.parse(m.data) } } catch { return { source: 'nats', ref: m.seq } }
  })
}
async function latestFromDb() {
  const row = (await sql('SELECT id, doc, signature, cert_pem, (SELECT max(nats_seq) FROM chain_anchor) FROM chain_anchor ORDER BY id DESC LIMIT 1'))[0]
  return row ? { source: 'db', ref: Number(row[0]), doc: row[1], signature: row[2], cert: row[3], natsSeq: row[4] === null ? 0 : Number(row[4]) } : null
}

/** Kiểm chữ ký một mốc neo bằng khóa neo của nền tảng. `certs`: chứng thư khóa neo, cũ trước mới sau (một chuỗi PEM cũng được).
 *  Chứng thư trong mốc phải là một trong số đó; khóa đã bị thay (vd. chuyển sang HSM) chỉ còn hợp lệ cho mốc ghi TRƯỚC lúc thay,
 *  nên ai lấy được khóa phần mềm cũ cũng không ký được mốc mới. Trả null nếu đúng, ngược lại là lý do. */
export function verifyAnchor(anchor, certs) {
  try {
    if (typeof anchor?.doc !== 'string' || typeof anchor.signature !== 'string') return 'mốc neo thiếu nội dung hoặc chữ ký'
    const list = Array.isArray(certs) ? certs : [certs]
    const i = list.indexOf(anchor.cert)
    if (i < 0) return 'mốc neo ký bằng chứng thư lạ'
    const certPem = list[i]
    new X509Certificate(certPem) // eslint-disable-line no-new
    if (!verify('sha256', Buffer.from(anchor.doc), { key: createPublicKey(certPem), dsaEncoding: 'der' }, Buffer.from(anchor.signature, 'base64'))) return 'chữ ký mốc neo không khớp nội dung'
    if (i < list.length - 1 && Date.parse(JSON.parse(anchor.doc).at) >= Date.parse(new X509Certificate(list[i + 1]).validFrom)) return 'mốc neo ký bằng khóa neo đã bị thay'
    return null
  } catch (err) {
    return `mốc neo hỏng: ${err.message}`
  }
}

/** Kiểm chuỗi liên kết giữa các mốc liền nhau (cũ tới mới): mỗi mốc phải ghi đúng mã băm của mốc ngay trước. Hàm thuần. */
export function checkLinks(anchors) {
  const problems = []
  for (let i = 1; i < anchors.length; i++) {
    const [before, now] = [anchors[i - 1], anchors[i]]
    if (!before.body || !now.body) continue // mốc hỏng đã được báo ở chỗ khác
    if (now.body.prev !== sha(before.doc)) problems.push(`${now.source} ${now.ref}: không nối với mốc trước ${before.ref} (có mốc bị xóa hay bị thay giữa hai mốc)`)
  }
  return problems
}

/** Đọc mốc mới nhất từ mọi nơi cất. Trả về:
 *  newest: mốc hợp lệ mới nhất ở NGOÀI CSDL (S3, NATS); problems: dấu hiệu bị xóa, bị sửa (chữ ký sai, đứt chuỗi mốc, S3 thiếu mốc
 *  mà NATS hay CSDL có, stream NATS bị xóa); warnings: lệch không chứng tỏ mất dữ liệu (NATS tắt lúc neo, bảng chain_anchor thiếu dòng);
 *  errors: không đọc được nơi cất. */
export async function latest(certs) {
  const problems = []
  const warnings = []
  const errors = []
  const read = async (fn, label) => fn().catch((err) => { errors.push(`${label}: ${err.message}`); return null })
  const [recent, fromNats, fromDb] = await Promise.all([read(recentFromS3, 'kho S3 mốc neo'), read(latestFromNats, 'NATS DX_ANCHOR'), read(latestFromDb, 'bảng chain_anchor')])
  const fromS3 = recent?.at(-1) ?? null
  const all = [...(recent ?? []), fromNats, fromDb].filter(Boolean)
  for (const a of all) {
    const bad = verifyAnchor(a, certs)
    a.valid = !bad
    if (bad) problems.push(`${a.source} ${a.ref}: ${bad}`)
    else a.body = JSON.parse(a.doc)
  }
  problems.push(...checkLinks(recent ?? []))
  const valid = all.filter((a) => a.valid).sort((x, y) => Date.parse(y.body.at) - Date.parse(x.body.at))
  const newest = valid.find((a) => a.source !== 'db') ?? null
  const top = valid[0]
  const settled = top && Date.now() - Date.parse(top.body.at) > GRACE_MS // mốc đang ghi dở chưa tính là lệch
  if (settled) {
    // S3 là nơi cất chính: thiếu mốc mới nhất (mà NATS hay CSDL vẫn có) là đã bị xóa bớt.
    if (fromS3?.valid && fromS3.doc !== top.doc) problems.push(`kho S3 mốc neo: thiếu mốc mới nhất (${top.body.at}), chỉ còn mốc ${fromS3.body.at}`)
    if (!fromS3 && !errors.some((e) => e.startsWith('kho S3'))) problems.push(`kho S3 mốc neo: không còn mốc nào trong ${LOOKBACK_DAYS} ngày gần đây`)
    if (fromNats?.valid && fromNats.doc !== top.doc) warnings.push(`NATS DX_ANCHOR: chưa có mốc mới nhất (${top.body.at}), có thể NATS tắt lúc neo`)
    if (env.NATS_URL && !fromNats && !errors.some((e) => e.startsWith('NATS'))) warnings.push('NATS DX_ANCHOR: chưa có mốc nào')
    // Stream cấm xóa tin nhưng người có quyền quản trị NATS vẫn xóa được cả stream: số thứ tự tụt dưới mức đã ghi là dấu hiệu đó.
    if (env.NATS_URL && fromDb?.natsSeq && !errors.some((e) => e.startsWith('NATS')) && Number(fromNats?.ref ?? 0) < fromDb.natsSeq) {
      problems.push(`NATS DX_ANCHOR: mất mốc neo (đã ghi tới tin ${fromDb.natsSeq}, nay chỉ còn tới ${fromNats?.ref ?? 0}); stream bị xóa hoặc tạo lại`)
    }
    if (fromDb?.valid && fromDb.doc !== top.doc) warnings.push(`bảng chain_anchor: thiếu mốc mới nhất (${top.body.at})`)
  }
  return { newest, sources: all.map((a) => ({ source: a.source, ref: a.ref, at: a.body?.at, valid: a.valid })), problems, warnings, errors }
}

let lastAt = 0
let running = null
/** Neo đầu chuỗi hiện tại. ack = giám đốc xác nhận các sự cố đã ghi (tên người xác nhận nằm trong mốc). force = neo cả khi không đổi.
 *  Các lần gọi chồng nhau (neo tự động, neo tay) chạy lần lượt, để mốc sau luôn so với mốc trước. */
export async function anchorNow(opts = {}) {
  while (running) await running.catch(() => {})
  running = doAnchor(opts)
  try { return await running } finally { running = null }
}
async function doAnchor({ ack = null, force = false }) {
  const key = await ensureAnchorKey()
  const read = await latest(await anchorCerts())
  // Không đọc được kho S3 thì không biết mốc trước: dừng, khỏi neo đè lên một chuỗi chưa kiểm. NATS lỗi thì vẫn neo theo S3.
  const s3Error = read.errors.find((e) => e.startsWith('kho S3'))
  if (s3Error) throw new Error(s3Error)
  const newest = read.newest
  const prev = newest?.body ?? null
  const cur = await heads()
  const problems = [...read.problems, ...(await check(prev?.heads, prev?.at))]
  const same = prev && JSON.stringify(prev.heads) === JSON.stringify(cur)
  if (!force && !ack && same && !problems.length && Date.now() - Date.parse(prev.at) < HEARTBEAT_MS) { lastAt = Date.now(); return { skipped: 'không có thay đổi' } }
  const incidents = { total: 0, acknowledged: 0, last: [], ...(prev?.incidents ?? {}) }
  const at = new Date().toISOString()
  if (problems.length) {
    incidents.total += 1
    incidents.last = [...incidents.last, { at, problems: problems.slice(0, 20) }].slice(-10)
  }
  if (ack) { incidents.acknowledged = incidents.total; incidents.ack_by = ack; incidents.ack_at = at }
  const doc = JSON.stringify({ v: 1, at, heads: cur, prev: newest ? sha(newest.doc) : null, incidents })
  const docSha = sha(doc)
  const anchor = { doc, signature: await signWith(key, doc), cert: key.certPem }
  await ensureBucket()
  const s3Key = keyOf(at, docSha)
  const put = await s3(objectPath(s3Key), { method: 'PUT', body: JSON.stringify(anchor) })
  if (!put.ok) throw new Error(`không ghi được mốc neo lên S3 (${put.status})`)
  const natsSeq = await withNats((nc) => publishAnchor(nc, anchor, docSha)).catch((err) => { console.error('Mốc neo: chưa ghi được lên NATS:', err.message); return null })
  await sql(`INSERT INTO chain_anchor (at, doc, doc_sha256, signature, cert_pem, s3_key, nats_seq, incidents)
    VALUES (${lit(at)}, ${lit(doc)}, ${lit(docSha)}, ${lit(anchor.signature)}, ${lit(key.certPem)}, ${lit(s3Key)}, ${natsSeq ?? 'NULL'}, ${incidents.total - incidents.acknowledged})`)
  lastAt = Date.now()
  return { at, sha256: docSha, s3_key: s3Key, nats_seq: natsSeq, heads: cur, problems, incidents }
}

/** Phần mốc neo của GET /audit/verify. */
export async function verifyAnchors() {
  const key = await ensureAnchorKey()
  const { newest, sources, problems, warnings, errors } = await latest(await anchorCerts())
  problems.push(...errors.map((e) => `không kiểm được: ${e}`))
  const cert_sha256 = fingerprint(key.certPem)
  if (!newest) {
    warnings.push('chưa có mốc neo nào ở ngoài CSDL: chưa phát hiện được việc xóa dòng cuối')
    return { ok: problems.length === 0, anchor: null, sources, problems, warnings, cert_sha256 }
  }
  const body = newest.body
  problems.push(...(await check(body.heads, body.at)))
  const open = body.incidents.total - body.incidents.acknowledged
  if (open > 0) problems.push(`có ${open} sự cố chuỗi băm chưa được giám đốc xác nhận (lần gần nhất lúc ${body.incidents.last.at(-1)?.at})`)
  const age = Date.now() - Date.parse(body.at)
  if (INTERVAL_S > 0 && age > Math.max(3 * INTERVAL_S * 1000, 60_000) && JSON.stringify(await heads()) !== JSON.stringify(body.heads)) {
    warnings.push(`mốc neo mới nhất đã cũ ${Math.round(age / 1000)} giây: các thay đổi sau đó chưa được neo`)
  }
  return { ok: problems.length === 0, anchor: { at: body.at, sha256: sha(newest.doc), heads: body.heads, incidents: body.incidents }, sources, problems, warnings, cert_sha256 }
}

let lastError = ''
/** Neo định kỳ. Vừa neo tay (POST /audit/anchor) thì chờ đủ một chu kỳ mới neo tự động. */
export function startAnchoring() {
  if (!(INTERVAL_S > 0)) return
  setInterval(async () => {
    if (Date.now() - lastAt < INTERVAL_S * 1000 - 500) return
    try {
      const r = await anchorNow()
      if (r.problems?.length) console.error('Mốc neo: chuỗi băm không nối dài mốc trước:', r.problems.join('; '))
      lastError = ''
    } catch (err) {
      if (err.message !== lastError) console.error('Mốc neo thất bại:', err.message) // chỉ ghi khi lỗi đổi
      lastError = err.message
    }
  }, 5000).unref()
}
