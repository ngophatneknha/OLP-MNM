// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Hạ tầng dùng chung cho bộ kiểm thử đối chiếu đề thi. Chạy với hệ thống đang chạy (docker compose up -d).
// Không phụ thuộc thư viện ngoài: node:test + fetch.

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Tarball phát hành không có thư mục .git: các ca kiểm lịch sử commit và thẻ tự bỏ qua, kèm lý do.
export const NO_GIT = existsSync(resolve(ROOT, '.git')) ? false : 'cần kho git (bản giải nén từ tarball không có lịch sử)'
export const KC = process.env.KC_URL ?? 'http://localhost:8081'
export const GW = process.env.GW_URL ?? 'http://localhost:9080'
export const WEB = process.env.WEB_URL ?? 'http://localhost:3000'
const TOKEN_URL = `${KC}/realms/dxlab/protocol/openid-connect/token`
export const PASSWORD = 'dxlab-dev'

/**
 * Gọi cổng API như một máy khách đúng mực: bị giới hạn tần suất (429) thì chờ hết cửa sổ theo `X-RateLimit-Reset` rồi gọi lại.
 * Giới hạn mỗi tuyến tính theo địa chỉ IP và dành cho một người dùng; các tệp kiểm thử chạy song song từ cùng một IP nên cộng dồn
 * có thể vượt (vd. tuyến /audit, /lineage, /archive, /sensors, /ingest: 60 lần mỗi phút). Ca nào cần thấy 429 (T1-GW-12) gọi fetch trực tiếp.
 *
 * Kết nối giữ sống bị cổng đóng (sau 60 giây rảnh) trong lúc vòng sự kiện của Node đang bị chặn bởi sql()/run() (execFileSync,
 * vd. chờ khóa ACCESS EXCLUSIVE của ALTER TABLE): bộ hẹn giờ đóng kết nối rảnh của fetch không chạy được, nên lần gọi sau đi trên
 * kết nối đã chết và lỗi "other side closed" trước khi có phản hồi. Yêu cầu GET/HEAD (idempotent, RFC 9110 mục 9.2.2) thì gửi
 * lại; truy vấn GraphQL `query` (chỉ đọc, gửi bằng POST) cũng vậy. Mỗi lần hỏng loại bỏ một kết nối chết khỏi bể kết nối, mà bể có
 * thể còn vài kết nối cùng chết, nên gửi lại tối đa 3 lần. Yêu cầu ghi (`mutation`, POST khác) không gửi lại để không ghi hai lần.
 */
const graphqlQuery = (body) => { try { return /^\s*(query\b|\{)/.test(JSON.parse(body).query) } catch { return false } }
export async function gwFetch(url, init = {}) {
  const method = (init.method ?? 'GET').toUpperCase()
  const idempotent = ['GET', 'HEAD'].includes(method) || (method === 'POST' && graphqlQuery(init.body))
  let resent = 0
  for (let attempt = 1; ; attempt++) {
    let res
    try {
      res = await fetch(url, init)
    } catch (err) {
      if (!idempotent || resent >= 3 || err.cause?.code !== 'UND_ERR_SOCKET') throw err
      resent += 1
      attempt -= 1
      continue
    }
    if (res.status !== 429 || attempt >= 3) return res
    await res.arrayBuffer()
    const reset = Number(res.headers.get('x-ratelimit-reset'))
    await new Promise((ok) => setTimeout(ok, ((reset > 0 && reset <= 60 ? reset : 60) + 1) * 1000))
  }
}

export const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, ...opts })

/** Chạy SQL trong container PostgreSQL bằng quyền chủ sở hữu CSDL (để đối chứng độc lập với lớp API). */
export function sql(query, db = 'dxlab') {
  return run('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'dxlab', '-d', db, '-At', '-F', '|', '-c', query]).trim()
}

const cache = new Map()
const pending = new Map()
/** Đăng nhập bằng mật khẩu (ROPC). Keycloak 26 từ chối mọi lần đăng nhập khác của CÙNG một người khi một lần đang xử lý
 *  (chống dò mật khẩu song song; trả "Invalid user credentials", sự kiện user_temporarily_disabled, không tính là sai mật khẩu).
 *  Vì vậy trong một tiến trình, các lời gọi đồng thời cho cùng người dùng chờ chung một lần đăng nhập; giữa các tệp kiểm thử
 *  (tiến trình khác nhau) thì thử lại sau một khoảng ngẫu nhiên để không đụng nhau lần nữa. */
export function login(user, password = PASSWORD, client = 'dxlab-cli') {
  const key = `${user}/${client}`
  if (password === PASSWORD && cache.has(key) && cache.get(key).exp > Date.now()) return Promise.resolve(cache.get(key).token)
  if (password !== PASSWORD) return requestToken(user, password, client)
  if (!pending.has(key)) {
    pending.set(key, requestToken(user, password, client)
      .then((token) => { cache.set(key, { token, exp: Date.now() + 200_000 }); return token })
      .finally(() => pending.delete(key)))
  }
  return pending.get(key)
}
/** Gọi cấp token bằng mật khẩu, trả JSON của Keycloak. `retry`: mật khẩu chắc chắn đúng, bị từ chối chỉ vì đụng một lần đăng
 *  nhập khác của cùng người (xem login) nên thử lại; ca kiểm sai mật khẩu thì không thử lại. */
export async function passwordGrant(user, password, client = 'dxlab-cli', { retry = true } = {}) {
  let res
  for (let i = 0; i < 8; i += 1) {
    res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ grant_type: 'password', client_id: client, username: user, password }) })
    if (res.ok || !retry) break
    await res.arrayBuffer()
    await wait(300 + Math.floor(Math.random() * 1200))
  }
  if (!res.ok) throw new Error(`đăng nhập ${user}: ${res.status} ${await res.text()}`)
  return res.json()
}
const requestToken = async (user, password, client) => (await passwordGrant(user, password, client, { retry: password === PASSWORD })).access_token
// staffb1, managerb1, directorb1 thuộc tổ chức B (org_id = orgb), dùng để kiểm tra cách ly giữa các tổ chức.
export const ROLE = { staff1: 'staff', staff2: 'staff', manager1: 'manager', director1: 'director', accountant1: 'accountant', staffb1: 'staff', managerb1: 'manager', directorb1: 'director' }

export async function gqlRaw(token, query, variables, role) {
  const res = await gwFetch(`${GW}/v1/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(role ? { 'x-hasura-role': role } : {}) },
    body: JSON.stringify({ query, variables }),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}
/** Gọi GraphQL với tư cách một người dùng mẫu; trả { data, errors, status }. */
export async function as(user, query, variables) {
  const { status, body } = await gqlRaw(await login(user), query, variables, ROLE[user])
  return { status, data: body?.data, errors: body?.errors }
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export async function until(fn, what, ms = 60_000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`quá hạn chờ: ${what}`)
    await wait(1000)
  }
}

export const uid = () => randomUUID().replace(/-/g, '').slice(0, 8)

export const SPEC = {
  fields: [{ key: 'so_tien', label: 'Số tiền', type: 'number', required: true }],
  steps: [
    { key: 'truong_phong', name: 'Trưởng phòng duyệt', role: 'manager' },
    { key: 'giam_doc', name: 'Giám đốc duyệt', role: 'director', when: { field: 'so_tien', op: '>', value: 5000000 } },
    { key: 'chi_tien', name: 'Kế toán chi tiền', role: 'accountant', type: 'task' },
  ],
}

/** Quản lý xuất bản một quy trình thử và chờ hệ thống sinh xong. */
export async function publishApp(spec = SPEC, user = 'manager1') {
  const key = `kt_${uid()}`
  const r = await as(user, 'mutation($o: app_insert_input!) { insert_app_one(object: $o) { key } }', { o: { key, name: `Kiểm thử ${key}`, spec } })
  if (r.errors) throw new Error(JSON.stringify(r.errors))
  await until(async () => (await as(user, 'query($k: String!) { app_by_pk(key: $k) { status } }', { k: key })).data?.app_by_pk?.status === 'published', `quy trình ${key} xuất bản`)
  return key
}
export async function submit(user, appKey, data) {
  return as(user, 'mutation($o: submission_insert_input!) { insert_submission_one(object: $o) { id status } }', { o: { app_key: appKey, data } })
}
export const act = (user, id, step, action, note) =>
  as(user, 'mutation($o: submission_event_insert_input!) { insert_submission_event_one(object: $o) { id } }', { o: { submission_id: id, step_key: step, action, note } })
export const status = async (user, id) =>
  (await as(user, 'query($i: uuid!) { submission_by_pk(id: $i) { status current_step waiting_role } }', { i: id })).data?.submission_by_pk
export const waitStatus = (user, id, want, what) =>
  until(async () => { const s = await status(user, id); return s && Object.entries(want).every(([k, v]) => s[k] === v) ? s : null }, what ?? `hồ sơ ${id} ${JSON.stringify(want)}`)

export const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
