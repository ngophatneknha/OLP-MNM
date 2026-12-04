// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Chạy SQL bằng quyền quản trị qua Hasura (bridge không có trình điều khiển PostgreSQL riêng), và ghi thay người dùng qua Hasura.
import { current, withSpan, traceIdOf } from './trace.js'

const { HASURA_URL, HASURA_ADMIN_SECRET } = process.env

/** Tiêu đề cho việc của chính bridge (sự kiện, lịch, kho lạnh, thiết bị): khóa quản trị, người làm luôn là `workflow-bridge`, kèm mã
 *  truy vết. Hasura đưa các x-hasura-* này vào phiên (hasura.user) cho cả GraphQL lẫn run_sql, trigger audit_log đọc từ đó
 *  (infra/postgres/init/11-audit.sql). Ở đây bridge không bao giờ nhân danh người dùng: việc người dùng yêu cầu đi qua asUser
 *  (token của họ) hoặc gqlAs (quyền của vai trò họ trong Hasura). */
export function adminHeaders(ctx = current()) {
  const h = { 'x-hasura-admin-secret': HASURA_ADMIN_SECRET, 'content-type': 'application/json', 'x-hasura-dx-actor': 'workflow-bridge' }
  if (ctx?.span) h['x-hasura-dx-trace-id'] = traceIdOf(ctx.span)
  return h
}

/** Ghi thay người dùng trên bảng chỉ bridge được ghi (cảm biến, thuê bao NGSI-LD): Hasura áp quyền `backend_only` của vai trò người
 *  gọi (tổ chức, chủ sở hữu) như với lệnh GraphQL thường, và trigger audit_log ghi người đó, đi qua bridge. Người dùng gọi thẳng
 *  GraphQL không thấy các lệnh này (cần khóa quản trị), nên không vượt được phần kiểm tra của bridge (SSRF, hạn mức, mã thiết bị).
 *  `claims` là token đã được cổng API xác thực. */
export async function gqlAs(claims, org, role, query, variables) {
  const headers = {
    ...adminHeaders(), 'x-hasura-use-backend-only-permissions': 'true', 'x-hasura-role': role,
    'x-hasura-user-id': String(claims.sub ?? ''), 'x-hasura-org-id': org, // tên người (có dấu) không đi được trong tiêu đề HTTP: ghi như cột
  }
  const res = await fetch(`${HASURA_URL}/v1/graphql`, { method: 'POST', headers, body: JSON.stringify({ query, variables }) })
  const json = await res.json()
  if (!res.ok || json.errors) throw new Error(`Hasura: ${JSON.stringify(json.errors ?? json)}`)
  return json.data
}

/** Trả về các dòng (bỏ dòng tên cột), giá trị là chuỗi; NULL của SQL (Hasura trả thành chuỗi "NULL") được trả về null. Chỉ ghép vào câu lệnh giá trị đã kiểm tra chặt hoặc đã qua lit(). */
export async function sql(query) {
  const op = /^\s*(\w+)/.exec(query)?.[1]?.toUpperCase() ?? 'SQL'
  return withSpan(`SQL ${op}`, { kind: 'client', attributes: { 'db.system': 'postgresql', 'db.operation': op } }, async () => {
    const res = await fetch(`${HASURA_URL}/v2/query`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql: query } }),
    })
    const json = await res.json()
    if (!res.ok || json.error) throw new Error(`run_sql: ${JSON.stringify(json)}`)
    return (json.result ?? []).slice(1).map((row) => row.map((v) => (v === 'NULL' ? null : v)))
  })
}

/** Chuỗi thành hằng SQL: nhân đôi dấu nháy đơn, cấm ký tự NUL. */
export const lit = (value) => {
  const s = String(value)
  if (s.includes(String.fromCharCode(0))) throw new Error('Chuỗi chứa ký tự NUL')
  return `'${s.replaceAll("'", "''")}'`
}
