// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cổng NGSI-LD (ETSI GS CIM 009) cho cảm biến, để hệ thống bên ngoài đọc, ghi và theo dõi theo chuẩn không gian dữ liệu (data space):
//  - GET    /ngsi-ld/v1/entities[?type=Device&limit=N]   danh sách thực thể của tổ chức người gọi (trưởng phòng, giám đốc)
//  - GET    /ngsi-ld/v1/entities/<id>                    một thực thể
//  - POST   /ngsi-ld/v1/entities                         tạo Device (giám đốc); trả token thiết bị một lần, như POST /sensors
//  - PATCH  /ngsi-ld/v1/entities/<id>/attrs              cập nhật số đo `value` (giám đốc); đi chung đường với /telemetry
//  - POST   /ngsi-ld/v1/subscriptions                    đăng ký thuê bao (giám đốc): số đo thỏa q thì POST Notification tới endpoint
//  - GET    /ngsi-ld/v1/subscriptions[/<id>]             xem thuê bao của tổ chức, kèm trạng thái gửi (trưởng phòng, giám đốc)
//  - DELETE /ngsi-ld/v1/subscriptions/<id>               hủy thuê bao (giám đốc)
// Kiểu Device theo Smart Data Models. Ghi (tạo, cập nhật, thuê bao) cần token Keycloak đã qua cổng APISIX và vai trò giám đốc.
// Chống SSRF (bridge bị lợi dụng gọi vào mạng nội bộ) khi gửi thông báo, ba lớp:
//  1. lúc đăng ký: máy:cổng của endpoint phải nằm trong NGSI_NOTIFY_ALLOW, không kèm tài khoản, chỉ http(s);
//  2. lúc gửi: phân giải DNS rồi kiểm MỌI địa chỉ, chặn loopback, mạng riêng, link-local (gồm 169.254.169.254 của dịch vụ metadata
//     trên máy ảo đám mây), CGNAT, multicast, IPv6 nội bộ; kết nối đúng địa chỉ vừa kiểm (chống DNS rebinding: tên đổi địa chỉ
//     giữa lúc kiểm và lúc kết nối). Máy nội bộ chỉ được nhận khi tên có trong NGSI_NOTIFY_PRIVATE (máy nhận thử ngsi-sink);
//  3. không theo chuyển hướng (3xx ghi thành lỗi), quá 5 giây thì hủy, không đọc thân phản hồi.
// Mỗi tổ chức tối đa NGSI_MAX_SUBSCRIPTIONS thuê bao (mặc định 50); q tối đa 200 ký tự, không dùng eval.
// shortcut: tập con của chuẩn: một kiểu Device, chỉ ghi được thuộc tính value, q chỉ gồm so sánh số/đúng-sai nối bằng ";" (và),
// gửi thông báo một lần không thử lại, chưa có DELETE thực thể, truy vấn thời gian (temporal) hay đăng ký nguồn (registration).
import { randomUUID } from 'node:crypto'
import { lookup as dnsLookup } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import http from 'node:http'
import https from 'node:https'
import { HttpError } from './files.js'
import { claimsOf, rolesOf, orgOf } from './cold.js'
import { listSensors, createSensor, recordReadings, readJson, onReadings } from './sensors.js'
import { sql, lit, gqlAs, adminHeaders } from './db.js'

const CORE = 'https://uri.etsi.org/ngsi-ld/v1/ngsi-ld-core-context.jsonld'
const CONTEXT = [CORE, { '@vocab': 'https://dxlab.example/ns#' }]
const LINK = `<${CORE}>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"`
const NOTIFY_TIMEOUT_MS = 5000
const MAX_SUBS = Number(process.env.NGSI_MAX_SUBSCRIPTIONS) || 50

export const entityId = (org, key) => `urn:ngsi-ld:Device:${org}:${key}`

/** Một dòng của listSensors -> thực thể NGSI-LD (Property, GeoProperty, observedAt theo chuẩn). */
export function toEntity(org, s) {
  const e = {
    id: entityId(org, s.key),
    type: 'Device',
    name: { type: 'Property', value: s.name },
    value: { type: 'Property', value: s.last_value, unitCode: s.unit, ...(s.last_at ? { observedAt: new Date(s.last_at).toISOString() } : {}) },
    threshold: { type: 'Property', value: s.threshold, unitCode: s.unit },
    direction: { type: 'Property', value: s.direction },
    alarm: { type: 'Property', value: s.alarm },
    '@context': CONTEXT,
  }
  if (s.lat !== null && s.lon !== null) e.location = { type: 'GeoProperty', value: { type: 'Point', coordinates: [s.lon, s.lat] } } // NGSI-LD/GeoJSON: kinh độ trước
  return e
}

const prop = (attr) => (attr && typeof attr === 'object' && !Array.isArray(attr) ? attr.value : attr)

/** Thực thể Device do bên ngoài gửi -> dữ liệu đăng ký cảm biến. id phải là URN Device của chính tổ chức người gọi. */
export function fromEntity(org, e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new HttpError(400, 'Thực thể phải là một đối tượng JSON')
  if (e.type !== 'Device') throw new HttpError(400, 'Chỉ hỗ trợ kiểu Device')
  const m = typeof e.id === 'string' && e.id.match(/^urn:ngsi-ld:Device:([^:]+):([^:]+)$/)
  if (!m) throw new HttpError(400, 'id phải có dạng urn:ngsi-ld:Device:<tổ chức>:<mã>')
  if (m[1] !== org) throw new HttpError(403, 'Không tạo thực thể cho tổ chức khác')
  const unit = e.threshold?.unitCode ?? e.value?.unitCode ?? ''
  const b = { key: m[2], name: prop(e.name), unit, threshold: prop(e.threshold), direction: prop(e.direction), repair_app: prop(e.repairApp) }
  const point = e.location?.value
  if (e.location !== undefined) {
    if (e.location?.type !== 'GeoProperty' || point?.type !== 'Point' || !Array.isArray(point.coordinates) || point.coordinates.length !== 2) throw new HttpError(400, 'location phải là GeoProperty kiểu Point [kinh độ, vĩ độ]')
    ;[b.lon, b.lat] = point.coordinates
  }
  return b
}

// q của NGSI-LD, tập con: "value>8", "value>=8;value<30", "alarm==true". Dấu ";" là "và".
const Q_TERM = /^(value|threshold|alarm)(==|!=|>=|<=|>|<)(-?\d+(?:\.\d+)?|true|false)$/
/** Biên dịch q thành hàm kiểm thực thể; q sai cú pháp thì báo lỗi 400 ngay lúc đăng ký thay vì im lặng không gửi. */
export function parseQ(q) {
  if (q === undefined || q === null || q === '') return () => true
  if (typeof q !== 'string' || q.length > 200) throw new HttpError(400, 'q phải là chuỗi ngắn hơn 200 ký tự')
  const terms = q.split(';').map((t) => {
    const m = t.trim().match(Q_TERM)
    if (!m) throw new HttpError(400, `q không hợp lệ: "${t}". Hỗ trợ: value, threshold, alarm với == != > >= < <=, nối bằng ";"`)
    const [, attr, op, raw] = m
    const want = raw === 'true' ? true : raw === 'false' ? false : Number(raw)
    if (typeof want === 'boolean' && !['==', '!='].includes(op)) throw new HttpError(400, 'Giá trị đúng/sai chỉ so sánh bằng == hoặc !=')
    return { attr, op, want }
  })
  const cmp = { '==': (a, b) => a === b, '!=': (a, b) => a !== b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b }
  return (entity) => terms.every(({ attr, op, want }) => {
    const v = entity[attr]?.value
    return v !== null && v !== undefined && cmp[op](v, want)
  })
}

/** Danh sách máy được nhận thông báo, từ NGSI_NOTIFY_ALLOW="ten-may:cong,may-khac" (không ghi cổng là cổng mặc định của giao thức). */
export function allowList(env = process.env.NGSI_NOTIFY_ALLOW) {
  return new Set(String(env ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
}
/** Kiểm endpoint nhận thông báo: http(s), không kèm tài khoản, máy:cổng nằm trong danh sách cho phép. Danh sách rỗng là cấm hết. */
export function checkEndpoint(uri, allow = allowList()) {
  let u
  try { u = new URL(uri) } catch { throw new HttpError(400, 'notification.endpoint.uri không phải URL') }
  if (!['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'Endpoint chỉ được là http hoặc https')
  if (u.username || u.password) throw new HttpError(400, 'Endpoint không được chứa tài khoản')
  const host = u.hostname.toLowerCase()
  const port = u.port || (u.protocol === 'https:' ? '443' : '80')
  if (!allow.has(`${host}:${port}`) && !(allow.has(host) && !u.port)) throw new HttpError(400, `Endpoint ${host}:${port} chưa được phép nhận thông báo (NGSI_NOTIFY_ALLOW)`)
  return u.href
}

// Dải địa chỉ không được nhận thông báo (RFC 6890 và các dải dùng riêng).
const BLOCKED = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCKED.addSubnet(net, bits, 'ipv4')
// IPv4 dạng ánh xạ IPv6 (::ffff:a.b.c.d) được BlockList so với các dải IPv4 ở trên, nên không chặn cả dải ::ffff:0:0/96 (sẽ chặn nhầm mọi IPv4).
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['100::', 64], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) BLOCKED.addSubnet(net, bits, 'ipv6')
/** Địa chỉ IP thuộc dải nội bộ, đặc biệt hay metadata đám mây? */
export const blockedIp = (ip) => { const v = isIP(ip); return v === 0 || BLOCKED.check(ip, v === 4 ? 'ipv4' : 'ipv6') }

/**
 * Hàm lookup cho http.request: phân giải tên, từ chối nếu có BẤT KỲ địa chỉ nào bị chặn (trừ tên trong danh sách nội bộ được phép),
 * và trả đúng các địa chỉ đã kiểm để socket kết nối vào đó, không phân giải lần hai.
 */
export function safeLookup(privateHosts = allowList(process.env.NGSI_NOTIFY_PRIVATE), resolve = dnsLookup) {
  return (host, opts, cb) => {
    resolve(host, { all: true }, (err, addrs) => {
      if (err) return cb(err)
      const bad = addrs.find((a) => blockedIp(a.address))
      if (bad && !privateHosts.has(host.toLowerCase())) return cb(Object.assign(new Error(`địa chỉ nội bộ bị chặn (${bad.address})`), { code: 'EBLOCKED' }))
      const ok = opts?.family ? addrs.filter((a) => a.family === opts.family) : addrs
      if (!ok.length) return cb(Object.assign(new Error('không có địa chỉ phù hợp'), { code: 'ENOTFOUND' }))
      return opts?.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family)
    })
  }
}

/** POST JSON tới url qua safeLookup; không theo chuyển hướng, bỏ thân phản hồi. Trả mã trạng thái HTTP. */
export function postJson(url, body, headers, { privateHosts = allowList(process.env.NGSI_NOTIFY_PRIVATE), resolve = dnsLookup } = {}) {
  return new Promise((ok, fail) => {
    const u = new URL(url)
    const literal = u.hostname.replace(/^\[|\]$/g, '')
    // Tên là địa chỉ IP thì Node kết nối thẳng, không gọi lookup: kiểm ở đây.
    if (isIP(literal) && blockedIp(literal) && !privateHosts.has(literal)) return fail(Object.assign(new Error(`địa chỉ nội bộ bị chặn (${literal})`), { code: 'EBLOCKED' }))
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) }, lookup: safeLookup(privateHosts, resolve), timeout: NOTIFY_TIMEOUT_MS, agent: false }, (res) => {
      res.resume()
      ok(res.statusCode)
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('quá thời gian chờ'), { code: 'ETIMEDOUT' })))
    req.on('error', fail)
    req.end(body)
  })
}

/** Giải mã một đoạn đường dẫn; dấu % sai trả 400 thay vì để URIError thành lỗi 500. */
export function decodePath(seg) {
  try { return decodeURIComponent(seg) } catch { throw new HttpError(400, 'Đường dẫn mã hóa phần trăm không hợp lệ') }
}

const SUB_COLS = 'id, entity_id, watched, q, endpoint, throttling, created_at, times_sent, last_notification, last_success, last_failure, last_error'
const iso = (t) => (t ? new Date(t).toISOString() : undefined)
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))
const toArray = (pg) => (pg ? String(pg).replace(/^\{|\}$/g, '').split(',').filter(Boolean) : [])

function toSubscription([id, entity, watched, q, endpoint, throttling, created, sent, lastN, lastS, lastF, lastErr]) {
  return clean({
    id, type: 'Subscription',
    entities: [clean({ type: 'Device', id: entity })],
    watchedAttributes: toArray(watched),
    q,
    throttling: throttling === null ? undefined : Number(throttling),
    notification: clean({
      endpoint: { uri: endpoint, accept: 'application/json' },
      format: 'normalized',
      status: lastF && (!lastS || lastF > lastS) ? 'failed' : 'ok',
      timesSent: Number(sent),
      lastNotification: iso(lastN), lastSuccess: iso(lastS), lastFailure: iso(lastF), lastErrorReason: lastErr ?? undefined,
    }),
    status: 'active',
    createdAt: iso(created),
    '@context': CONTEXT,
  })
}

/**
 * Câu lệnh tạo thuê bao có kiểm giới hạn trong CÙNG giao dịch: khóa tư vấn theo tổ chức (giữ đến hết giao dịch) làm các yêu cầu song
 * song xếp hàng, rồi INSERT ... SELECT chỉ chèn khi số thuê bao hiện có còn nhỏ hơn giới hạn. Không dòng nào trả về là đã đủ chỗ.
 */
export function insertSubscriptionSql({ id, org, entity, watched, q, endpoint, throttling, owner, max }) {
  const nul = (v) => (v === null || v === undefined ? 'NULL' : lit(v))
  return `SELECT pg_advisory_xact_lock(hashtext(${lit(`ngsi_sub:${org}`)}));
INSERT INTO ngsi_subscription (id, org_id, entity_id, watched, q, endpoint, throttling, owner_id)
SELECT ${lit(id)}, ${lit(org)}, ${nul(entity)}, ${lit(`{${watched.join(',')}}`)}::text[], ${nul(q)}, ${lit(endpoint)}, ${throttling === null ? 'NULL' : Number(throttling)}, ${lit(owner)}
WHERE (SELECT count(*) FROM ngsi_subscription WHERE org_id = ${lit(org)}) < ${Number(max)}
RETURNING id`
}

/** Giữ chỗ gửi thông báo bằng một câu UPDATE nguyên tử: chỉ dòng nào còn hết giãn cách mới được cập nhật và trả về id. */
export const claimNotifySql = (subId) => `UPDATE ngsi_subscription SET last_notification = now() WHERE id = ${lit(subId)}
  AND (throttling IS NULL OR last_notification IS NULL OR last_notification < now() - make_interval(secs => throttling)) RETURNING id`

/** Như sql() nhưng mang phiên người dùng (người làm ghi vào audit_log là họ, qua bridge), cho việc cần giao dịch nhiều câu.
 *  Không gửi x-hasura-role: run_sql chỉ chạy với vai trò admin, đổi vai trò thì Hasura từ chối (access-denied). */
async function sqlAs(claims, org, query) {
  const headers = { ...adminHeaders(), 'x-hasura-user-id': String(claims.sub ?? ''), 'x-hasura-org-id': org }
  const res = await fetch(`${process.env.HASURA_URL}/v2/query`, { method: 'POST', headers, body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql: query } }) })
  const json = await res.json()
  if (!res.ok || json.error) throw new Error(`run_sql: ${JSON.stringify(json)}`)
  return (json.result ?? []).slice(1)
}

async function createSubscription(req, org) {
  const b = await readJson(req, 16 * 1024)
  if (!b || typeof b !== 'object' || b.type !== 'Subscription') throw new HttpError(400, 'type phải là Subscription')
  const id = b.id ?? `urn:ngsi-ld:Subscription:${randomUUID()}`
  if (typeof id !== 'string' || !/^urn:ngsi-ld:Subscription:[A-Za-z0-9._:-]{1,100}$/.test(id)) throw new HttpError(400, 'id thuê bao phải có dạng urn:ngsi-ld:Subscription:<mã>')
  const ents = b.entities ?? [{ type: 'Device' }]
  if (!Array.isArray(ents) || ents.length !== 1 || ents[0]?.type !== 'Device') throw new HttpError(400, 'entities phải gồm đúng một mục kiểu Device')
  const entity = ents[0].id
  if (entity !== undefined && (typeof entity !== 'string' || !entity.startsWith(`urn:ngsi-ld:Device:${org}:`))) throw new HttpError(400, 'entities[0].id phải là Device của tổ chức bạn')
  const watched = b.watchedAttributes ?? ['value']
  if (!Array.isArray(watched) || !watched.length || watched.some((a) => !['value', 'alarm'].includes(a))) throw new HttpError(400, 'watchedAttributes chỉ gồm value, alarm')
  parseQ(b.q)
  const throttling = b.throttling === undefined ? null : Number(b.throttling)
  if (throttling !== null && !(Number.isInteger(throttling) && throttling >= 0 && throttling <= 86400)) throw new HttpError(400, 'throttling là số giây nguyên từ 0 đến 86400')
  const endpoint = checkEndpoint(b.notification?.endpoint?.uri)
  if ((await sql(`SELECT 1 FROM ngsi_subscription WHERE id = ${lit(id)}`)).length) throw new HttpError(409, 'Thuê bao đã tồn tại')
  const claims = claimsOf(req)
  let rows
  try {
    rows = await sqlAs(claims, org, insertSubscriptionSql({ id, org, entity: entity ?? null, watched, q: b.q || null, endpoint, throttling, owner: claims.sub, max: MAX_SUBS }))
  } catch (err) {
    if (/duplicate key/i.test(String(err?.message))) throw new HttpError(409, 'Thuê bao đã tồn tại')
    throw err
  }
  if (!rows.length) throw new HttpError(403, `Tổ chức đã có đủ ${MAX_SUBS} thuê bao, hãy hủy bớt (NGSI_MAX_SUBSCRIPTIONS)`)
  return id
}

/** Gửi một Notification (dạng normalized) tới endpoint; lỗi mạng, địa chỉ bị chặn hay mã khác 2xx trả lý do (ghi làm lastFailure), không ném ra. */
export async function deliver(sub, entity, post = postJson) {
  const { '@context': _ctx, ...data } = entity
  const body = { id: `urn:ngsi-ld:Notification:${randomUUID()}`, type: 'Notification', subscriptionId: sub.id, notifiedAt: new Date().toISOString(), data: [data] }
  try {
    const status = await post(sub.endpoint, JSON.stringify(body), { 'content-type': 'application/json', link: LINK })
    return status >= 200 && status < 300 ? null : `HTTP ${status}` // 3xx cũng là lỗi: không theo chuyển hướng
  } catch (err) {
    return String(err?.code === 'EBLOCKED' || err?.code === 'ETIMEDOUT' ? err.message : err?.code ?? err?.message ?? err).slice(0, 200)
  }
}

/** Số đo mới của cảm biến key: gửi thông báo tới mọi thuê bao cùng tổ chức có q thỏa và hết thời gian giãn cách (throttling). */
export async function fanOut(org, key) {
  const id = entityId(org, key)
  const subs = await sql(`SELECT id, endpoint, q FROM ngsi_subscription
    WHERE org_id = ${lit(org)} AND (entity_id IS NULL OR entity_id = ${lit(id)})`)
  if (!subs.length) return
  const s = (await listSensors(org)).find((x) => x.key === key)
  if (!s) return
  const entity = toEntity(org, s)
  await Promise.all(subs.map(async ([subId, endpoint, q]) => {
    if (!parseQ(q)(entity)) return
    // Giữ chỗ nguyên tử trước khi gửi: hai số đo sát nhau chỉ một bên giành được (còn lại không có dòng trả về).
    if (!(await sql(claimNotifySql(subId))).length) return
    const error = await deliver({ id: subId, endpoint }, entity)
    await sql(error
      ? `UPDATE ngsi_subscription SET times_sent = times_sent + 1, last_failure = now(), last_error = ${lit(error)} WHERE id = ${lit(subId)}`
      : `UPDATE ngsi_subscription SET times_sent = times_sent + 1, last_success = now(), last_error = NULL WHERE id = ${lit(subId)}`)
  }))
}
onReadings(fanOut)

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { ...(body === undefined ? {} : { 'content-type': 'application/ld+json' }), link: LINK, ...headers })
  res.end(body === undefined ? undefined : JSON.stringify(body))
}
const ERR = { 400: 'BadRequestData', 401: 'InvalidRequest', 403: 'InvalidRequest', 404: 'ResourceNotFound', 405: 'OperationNotSupported', 409: 'AlreadyExists', 413: 'BadRequestData' }
const canRead = (req) => rolesOf(req).some((r) => ['director', 'manager'].includes(r))
const requireWrite = (req) => { if (!rolesOf(req).includes('director')) throw new HttpError(403, 'Chỉ giám đốc ghi thực thể và quản lý thuê bao') }

async function entities(req, res, url, org) {
  const path = url.pathname
  if (req.method === 'POST' && path === '/ngsi-ld/v1/entities') {
    requireWrite(req)
    const b = fromEntity(org, await readJson(req))
    const created = await createSensor(claimsOf(req), org, b)
    const id = entityId(org, created.key)
    // Chuẩn chỉ yêu cầu 201 + Location; thân phản hồi là phần mở rộng để thiết bị nhận token một lần.
    return send(res, 201, { id, deviceToken: created.token, note: created.note }, { location: `/ngsi-ld/v1/entities/${encodeURIComponent(id)}` })
  }
  const attrs = path.match(/^\/ngsi-ld\/v1\/entities\/([^/]+)\/attrs$/)
  if (attrs) {
    if (req.method !== 'PATCH') throw new HttpError(405, 'Chỉ hỗ trợ PATCH trên /attrs')
    requireWrite(req)
    const id = decodePath(attrs[1])
    const s = (await listSensors(org)).find((x) => entityId(org, x.key) === id)
    if (!s) throw new HttpError(404, 'Không tìm thấy thực thể')
    const b = await readJson(req)
    const names = Object.keys(b ?? {}).filter((k) => k !== '@context')
    if (!names.length || names.some((k) => k !== 'value')) throw new HttpError(400, 'Chỉ cập nhật được thuộc tính value (số đo)')
    const v = b.value
    if (!v || typeof v !== 'object' || (v.type ?? 'Property') !== 'Property') throw new HttpError(400, 'value phải là Property')
    await recordReadings(s.key, [{ value: v.value, ...(v.observedAt ? { at: v.observedAt } : {}) }])
    return send(res, 204)
  }
  if (req.method !== 'GET') throw new HttpError(405, 'Phương thức không được hỗ trợ')
  if (!canRead(req)) throw new HttpError(403, 'Chỉ trưởng phòng và giám đốc xem thực thể')
  const one = path.match(/^\/ngsi-ld\/v1\/entities\/([^/]+)$/)
  const oneId = one ? decodePath(one[1]) : null // giải mã trước khi chạm CSDL: % sai là lỗi của người gọi (400)
  const all = (await listSensors(org)).map((s) => toEntity(org, s))
  if (one) {
    const found = all.find((e) => e.id === oneId)
    if (!found) throw new HttpError(404, 'Không tìm thấy thực thể')
    return send(res, 200, found)
  }
  if (path !== '/ngsi-ld/v1/entities') throw new HttpError(404, 'Không tìm thấy')
  const type = url.searchParams.get('type')
  if (type && type !== 'Device') return send(res, 200, [])
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 1000)
  return send(res, 200, all.slice(0, limit))
}

async function subscriptions(req, res, url, org) {
  const one = url.pathname.match(/^\/ngsi-ld\/v1\/subscriptions\/([^/]+)$/)
  if (req.method === 'POST' && !one) {
    requireWrite(req)
    const id = await createSubscription(req, org)
    return send(res, 201, undefined, { location: `/ngsi-ld/v1/subscriptions/${encodeURIComponent(id)}` })
  }
  if (req.method === 'DELETE' && one) {
    requireWrite(req)
    const id = decodePath(one[1])
    // Hasura chỉ cho xóa thuê bao của tổ chức trong phiên (quyền backend_only của giám đốc; giám đốc xem được mã thuê bao như qua NGSI-LD).
    const gone = (await gqlAs(claimsOf(req), org, 'director', 'mutation($id: String!) { delete_ngsi_subscription(where: {id: {_eq: $id}}) { affected_rows } }', { id })).delete_ngsi_subscription.affected_rows
    if (!gone) throw new HttpError(404, 'Không tìm thấy thuê bao')
    return send(res, 204)
  }
  if (req.method !== 'GET') throw new HttpError(405, 'Phương thức không được hỗ trợ')
  if (!canRead(req)) throw new HttpError(403, 'Chỉ trưởng phòng và giám đốc xem thuê bao')
  const where = `org_id = ${lit(org)}${one ? ` AND id = ${lit(decodePath(one[1]))}` : ''}`
  const rows = (await sql(`SELECT ${SUB_COLS} FROM ngsi_subscription WHERE ${where} ORDER BY created_at, id`)).map(toSubscription)
  if (!one) return send(res, 200, rows)
  if (!rows.length) throw new HttpError(404, 'Không tìm thấy thuê bao')
  return send(res, 200, rows[0])
}

export async function handleNgsi(req, res) {
  try {
    if (!claimsOf(req).sub) throw new HttpError(401, 'Thiếu thông tin đăng nhập')
    const url = new URL(req.url, 'http://x')
    const org = orgOf(req)
    if (url.pathname === '/ngsi-ld/v1/subscriptions' || url.pathname.startsWith('/ngsi-ld/v1/subscriptions/')) return await subscriptions(req, res, url, org)
    if (url.pathname === '/ngsi-ld/v1/entities' || url.pathname.startsWith('/ngsi-ld/v1/entities/')) return await entities(req, res, url, org)
    throw new HttpError(404, 'Không tìm thấy')
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err)
    const status = err instanceof HttpError ? err.status : 500
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: `https://uri.etsi.org/ngsi-ld/errors/${ERR[status] ?? 'InternalError'}`, title: status === 500 ? 'Lỗi máy chủ' : err.message, status }))
  }
}
