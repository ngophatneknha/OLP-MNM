// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Trục sự kiện streaming (profile stream): mỗi dòng nhật ký duyệt submission_event được phát lên NATS JetStream, chủ đề
// dx.<tổ chức>.submission.<hành động> (approve, reject, done), để dịch vụ khác (báo cáo, AI, hệ thống đối tác) nghe và phát lại được.
// Mẫu outbox: không phát ngay trong lúc duyệt (NATS tắt thì việc duyệt vẫn chạy). Dòng submission_event chính là lệnh duyệt
// (cùng một INSERT, cùng giao dịch), nên đã duyệt là chắc chắn có sự kiện. Vòng lặp đọc các sự kiện CHƯA có dòng trong stream_published,
// phát kèm Nats-Msg-Id = mã sự kiện, JetStream xác nhận (ack) thì đánh dấu đúng sự kiện đó. Đánh dấu từng dòng (không dùng một mốc
// "id cuối") để giao dịch commit trễ, có id nhỏ hơn sự kiện đã phát, vẫn được phát. Mốc dưới last_id chỉ để truy vấn khỏi quét cả bảng:
// mốc chỉ vượt qua sự kiện đã phát và sự kiện cũ hơn 1 giờ (giao dịch duyệt không kéo dài tới 1 giờ).
// Giao hàng "ít nhất một lần": bridge chết giữa lúc phát và lúc đánh dấu thì tin được phát lại cùng Nats-Msg-Id; JetStream bỏ tin trùng
// trong cửa sổ 1 giờ, ngoài cửa sổ đó bên nghe phải tự bỏ trùng theo event_id (khóa duy nhất của mọi tin).
// Chạy nhiều bản bridge: chỉ bản giữ hợp đồng thuê (lease 30 giây, gia hạn mỗi vòng) trong stream_cursor được phát.
// Tin chỉ có mã hồ sơ, bước, hành động, trạng thái và thời điểm: không có dữ liệu biểu mẫu, ghi chú hay tên người (không PII).
// Máy khách NATS là @nats-io/transport-node và @nats-io/jetstream (nats.js 3.x, Apache-2.0, của dự án NATS).
// Bảo mật: máy chủ yêu cầu TLS (CA riêng do dịch vụ nats-certs tạo); máy khách chỉ tin CA trong NATS_CA, thiếu CA thì chứng thư của
// máy chủ không kiểm chứng được và kết nối bị từ chối trước khi gửi mật khẩu. Xác thực bằng tài khoản riêng (NATS_USER/NATS_PASSWORD):
// tài khoản của bridge chỉ được phát dx.> và quản lý stream DX (cộng tạo, phát, đọc stream mốc neo DX_ANCHOR), tài khoản đọc chỉ được nghe (infra/nats/nats.conf). Một tài khoản lộ
// không cho phép giả tin của bên kia.
// shortcut: thứ tự tin trên NATS gần đúng theo id (tin commit trễ đến sau), bên nghe sắp lại theo event_id nếu cần.
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { connect } from '@nats-io/transport-node'
import { jetstream, jetstreamManager } from '@nats-io/jetstream'
import { sql, lit } from './db.js'

// Bản 3.x tách JetStream khỏi kết nối: ca kiểm thử trong tests/ lấy hai hàm này từ đây (tests/ không có node_modules riêng).
export { jetstream, jetstreamManager }

const { NATS_URL = '', NATS_USER = '', NATS_PASSWORD = '', NATS_CA = '' } = process.env
export const STREAM = 'DX'
const BATCH = 200
const ACK_TIMEOUT_MS = 5000
const WINDOW_NS = 3600e9 // cửa sổ chống trùng của JetStream: 1 giờ
const LEASE_S = 30
const SETTLE = "interval '1 hour'" // sự kiện cũ hơn mức này coi như mọi giao dịch có id nhỏ hơn đã xong
export const OWNER = `${hostname()}:${process.pid}:${randomBytes(4).toString('hex')}`

/** Kết nối NATS bằng tài khoản và CA riêng (ca là nội dung PEM). inboxPrefix: tiền tố hộp thư trả lời riêng của tài khoản (reader dùng "_INBOX_reader"). Không tự nối lại: vòng outbox tự kết nối lại ở vòng sau. */
export function natsConnect(url = NATS_URL, { user = NATS_USER, pass = NATS_PASSWORD, ca = NATS_CA && readFileSync(NATS_CA, 'utf8'), inboxPrefix } = {}) {
  return connect({ servers: url, name: 'workflow-bridge', timeout: ACK_TIMEOUT_MS, reconnect: false, ...(user ? { user, pass } : {}), ...(ca ? { tls: { ca } } : {}), ...(inboxPrefix ? { inboxPrefix } : {}) })
}

/** Mã lỗi API JetStream (err_code) của lỗi, undefined nếu không phải lỗi API. Bản 3.x lấy qua apiError(). */
const apiCode = (err) => err.apiError?.().err_code

/** Tạo stream DX (chủ đề dx.>, lưu đĩa, giữ 30 ngày) nếu chưa có; đã có thì cập nhật cấu hình cho khớp. */
export async function ensureStream(nc) {
  const jsm = await jetstreamManager(nc, { checkAPI: false }) // tài khoản bridge không có quyền $JS.API.INFO
  const cfg = { name: STREAM, subjects: ['dx.>'], storage: 'file', retention: 'limits', max_age: 30 * 24 * 3600 * 1e9, duplicate_window: WINDOW_NS, num_replicas: 1 }
  try {
    await jsm.streams.add(cfg)
  } catch (err) {
    if (apiCode(err) !== 10058) throw err // 10058: stream đã có
    await jsm.streams.update(STREAM, cfg)
  }
}

// Stream giữ mốc neo chuỗi băm (anchor.js): không ai xóa hay dọn được từng tin (deny_delete, deny_purge), giữ mãi (không max_age).
// Tài khoản bridge chỉ được tạo stream, đọc thông tin, phát tin và đọc tin cuối (infra/nats/nats.conf); không có quyền cập nhật,
// xóa, dọn stream. Người có quyền quản trị NATS vẫn xóa được cả stream: bảng chain_anchor ghi số thứ tự tin để phát hiện việc đó.
export const ANCHOR_STREAM = 'DX_ANCHOR'
export const ANCHOR_SUBJECT = 'anchor.chain'
export const ANCHOR_CONFIG = { name: ANCHOR_STREAM, subjects: [ANCHOR_SUBJECT], storage: 'file', retention: 'limits', max_age: 0, num_replicas: 1, deny_delete: true, deny_purge: true, duplicate_window: WINDOW_NS }

/** Tạo stream mốc neo nếu chưa có; đã có thì chỉ kiểm nó còn ở chế độ cấm xóa, cấm dọn (không cập nhật: bridge không có quyền đó). */
export async function ensureAnchorStream(nc) {
  const jsm = await jetstreamManager(nc, { checkAPI: false })
  let info
  try {
    info = await jsm.streams.add(ANCHOR_CONFIG)
  } catch (err) {
    if (apiCode(err) !== 10058) throw err // 10058: stream đã có với cấu hình khác
    info = await jsm.streams.info(ANCHOR_STREAM)
  }
  if (!info.config.deny_delete || !info.config.deny_purge) throw new Error('NATS: stream mốc neo không ở chế độ cấm xóa, cấm dọn')
}
/** Ghi một mốc neo (đối tượng { doc, signature, cert }); trả số thứ tự trong stream. Cùng mã băm thì JetStream bỏ tin trùng. */
export async function publishAnchor(nc, anchor, docSha) {
  const ack = await jetstream(nc, { timeout: ACK_TIMEOUT_MS }).publish(ANCHOR_SUBJECT, JSON.stringify(anchor), { msgID: `anchor:${docSha}` })
  return ack.seq
}
/** Mốc neo mới nhất trong stream: { seq, data } hoặc null nếu chưa có tin nào. */
export async function lastAnchorMessage(nc) {
  const jsm = await jetstreamManager(nc, { checkAPI: false })
  try {
    const m = await jsm.streams.getMessage(ANCHOR_STREAM, { last_by_subj: ANCHOR_SUBJECT })
    if (!m) return null // bản 3.x trả null khi stream chưa có tin
    return { seq: m.seq, data: new TextDecoder().decode(m.data) }
  } catch (err) {
    if (apiCode(err) === 10037 || err.apiError?.().code === 404) return null // chưa có tin
    throw err
  }
}

const SAFE = /^[a-z0-9_-]+$/
/** Dòng submission_event (đã nối submission) -> chủ đề và nội dung tin. Mã tổ chức, hành động lạ thì bỏ (không ghép chủ đề tùy ý). */
export function toMessage([id, submission, no, app, step, action, status, org, at]) {
  if (!SAFE.test(org) || !SAFE.test(action)) return null
  return {
    subject: `dx.${org}.submission.${action}`,
    msgId: `submission_event:${id}`,
    data: { event_id: Number(id), submission_id: submission, no: no === null ? null : Number(no), app_key: app, step_key: step, action, status, org, at: new Date(at).toISOString() },
  }
}

/** Giữ hoặc gia hạn hợp đồng thuê; trả mốc dưới last_id nếu bản bridge này được phát, null nếu bản khác đang giữ. */
export async function lease(owner = OWNER) {
  const row = (await sql(`UPDATE stream_cursor SET holder = ${lit(owner)}, lease_until = now() + interval '${LEASE_S} seconds'
    WHERE name = 'submission_event' AND (holder IS NULL OR holder = ${lit(owner)} OR lease_until < now()) RETURNING last_id`))[0]
  return row ? Number(row[0]) : null
}

/** Dời mốc dưới: không vượt sự kiện chưa phát nào đang thấy được, không vượt sự kiện mới hơn SETTLE; dọn dấu đã nằm dưới mốc. */
async function advance(mark) {
  const unpublished = `NOT EXISTS (SELECT 1 FROM stream_published p WHERE p.event_id = e.id)`
  const next = Number((await sql(`UPDATE stream_cursor SET updated_at = now(), last_id = GREATEST(last_id, LEAST(
      COALESCE((SELECT min(e.id) - 1 FROM submission_event e WHERE e.id > ${mark} AND ${unpublished}), 9223372036854775807),
      COALESCE((SELECT max(e.id) FROM submission_event e WHERE e.id > ${mark} AND e.created_at < now() - ${SETTLE}), ${mark})))
    WHERE name = 'submission_event' RETURNING last_id`))[0]?.[0] ?? mark)
  if (next > mark) await sql(`DELETE FROM stream_published WHERE event_id <= ${next}`)
}

let conn = null
let lastError = ''
/** Một vòng outbox: phát các sự kiện chưa đánh dấu (trên mốc dưới), đánh dấu từng sự kiện đã được ack. Trả số sự kiện đã xử lý. */
export async function relayOnce() {
  if (!NATS_URL) return 0
  try {
    const mark = await lease()
    if (mark === null) return 0 // bản bridge khác đang phát
    if (!conn || conn.isClosed()) { conn = await natsConnect(); await ensureStream(conn) }
    const js = jetstream(conn, { timeout: ACK_TIMEOUT_MS })
    const rows = await sql(`SELECT e.id, e.submission_id, s.no, s.app_key, e.step_key, e.action, s.status, s.org_id, e.created_at
      FROM submission_event e JOIN submission s ON s.id = e.submission_id
      WHERE e.id > ${mark} AND NOT EXISTS (SELECT 1 FROM stream_published p WHERE p.event_id = e.id) ORDER BY e.id LIMIT ${BATCH}`)
    const done = []
    try {
      for (const row of rows) {
        const m = toMessage(row) // mã tổ chức, hành động lạ: không phát nhưng vẫn đánh dấu, khỏi thử lại mãi
        if (m) await js.publish(m.subject, JSON.stringify(m.data), { msgID: m.msgId }) // chờ ack của JetStream
        done.push(Number(row[0]))
      }
    } finally {
      if (done.length) await sql(`INSERT INTO stream_published (event_id) SELECT unnest(ARRAY[${done.join(',')}]::bigint[]) ON CONFLICT DO NOTHING`)
    }
    await advance(mark)
    lastError = ''
    return rows.length
  } catch (err) {
    conn?.close().catch(() => {})
    conn = null
    if (err.message !== lastError) console.error('Trục sự kiện (NATS):', err.message) // chỉ ghi khi lỗi đổi, khỏi ngập nhật ký
    lastError = err.message
    return 0
  }
}

let running = false
export function startRelay(ms = 2000) {
  if (!NATS_URL) return
  setInterval(async () => {
    if (running) return
    running = true
    try { while ((await relayOnce()) === BATCH); } finally { running = false }
  }, ms).unref()
}

