// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Z-11: nhật ký thay đổi dữ liệu (audit_log) và dòng đời một hồ sơ (lineage). Chạy trên hệ thống lõi, không cần profile tùy chọn.
// Mã ca: AUDIT-xx (ai sửa gì, lúc nào, chống sửa lén), LINEAGE-xx (dữ liệu đi đâu, từ khi nào).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { ROOT, GW, ROLE, SPEC, login, as, sql, until, uid, publishApp, submit, act, waitStatus, run, wait, gwFetch } from './lib.js'

const call = async (user, path, init = {}) => gwFetch(`${GW}${path}`, { ...init, headers: { authorization: `Bearer ${await login(user)}`, 'x-hasura-role': ROLE[user], ...init.headers } })
const rows = (q) => sql(q).split('\n').filter(Boolean)
const userId = async (user) => JSON.parse(Buffer.from((await login(user)).split('.')[1], 'base64url')).sub
/** Giữ khóa của MỘT chuỗi băm (cùng khóa trigger audit_row dùng: hashtext('dxlab-audit:<chuỗi>')) trong một phiên psql riêng: các lần ghi
 *  vào chuỗi đó chờ tới khi nhả, nên ca xóa rồi trả lại dòng cuối không làm dòng mới nối nhầm vào dòng trước (các tệp kiểm thử chạy
 *  song song). Chuỗi của tổ chức khác không bị chặn. */
async function holdAuditLock(chain = 'org:default') {
  const { spawn } = await import('node:child_process')
  const p = spawn('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'dxlab', '-d', 'dxlab', '-At'], { cwd: ROOT })
  let out = ''
  const seen = (mark) => new Promise((resolve, reject) => {
    const check = () => { if (out.includes(mark)) resolve() }
    p.stdout.on('data', (d) => { out += d; check() })
    p.on('exit', () => reject(new Error(`psql thoát trước khi thấy ${mark}: ${out}`)))
    check()
  })
  p.stdin.write(`SELECT pg_advisory_lock(hashtext('dxlab-audit:${chain}'));\n\\echo DA_KHOA\n`)
  await seen('DA_KHOA')
  return async () => { p.stdin.end(`SELECT pg_advisory_unlock(hashtext('dxlab-audit:${chain}'));\n`); await new Promise((r) => p.on('exit', r)) }
}
/** Sửa thẳng audit_log bằng quyền siêu quản trị, như kẻ có quyền máy chủ CSDL: session_replication_role = replica tắt trigger chặn sửa
 *  chỉ trong giao dịch này. Không dùng ALTER TABLE ... DISABLE TRIGGER: lệnh đó khóa cả bảng (AccessExclusiveLock) nên kẹt khóa chéo
 *  (deadlock) với các tệp kiểm thử khác đang ghi audit_log song song. */
/** Sửa actor_id của một dòng rồi tính lại mã băm của mọi dòng từ đó trở đi trong chuỗi: chuỗi vẫn khớp, như kẻ có quyền siêu quản trị làm. */
const rewrite = (chain, id, actor) => sql(`BEGIN; SELECT pg_advisory_xact_lock(hashtext('dxlab-audit:${chain}')); SET LOCAL session_replication_role = replica;
  UPDATE audit_log SET actor_id = '${actor}' WHERE id = ${id};
  DO $$ DECLARE r audit_log; p text; BEGIN
    SELECT coalesce((SELECT entry_hash FROM audit_log WHERE chain = '${chain}' AND id < ${id} ORDER BY id DESC LIMIT 1), repeat('0', 64)) INTO p;
    FOR r IN SELECT * FROM audit_log WHERE chain = '${chain}' AND id >= ${id} ORDER BY id LOOP
      r.prev_hash := p; r.entry_hash := audit_hash(p, r);
      UPDATE audit_log SET prev_hash = r.prev_hash, entry_hash = r.entry_hash WHERE id = r.id; p := r.entry_hash;
    END LOOP;
  END $$;
  COMMIT;`)
/** Chạy một đoạn mã trong container cầu nối (có khóa S3 của bridge, như người lấy được khóa đó). */
const inBridge = (script) => run('docker', ['compose', 'exec', '-T', 'workflow-bridge', 'node', '--input-type=module', '-e', script]).trim()
// Kho mốc neo: kho riêng nếu có ANCHOR_S3_URL, không thì kho S3 của hệ thống (cùng cách anchor.js chọn).
const S3 = `import { s3fetch } from '/app/s3.js'
  const target = process.env.ANCHOR_S3_URL ? { url: process.env.ANCHOR_S3_URL, accessKey: process.env.ANCHOR_S3_ACCESS_KEY, secretKey: process.env.ANCHOR_S3_SECRET_KEY } : {}
  const bucket = process.env.ANCHOR_S3_BUCKET || 'dxlab-anchor'`
// Token thật của giám đốc cho lời gọi từ trong container: bridge kiểm chữ ký ở mọi yêu cầu, token dựng tay bị 401 (BAUTH-01).
const directorToken = async () => `Bearer ${await login('director1')}`
const tamper = (set, where) => sql(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE audit_log SET ${set} WHERE ${where}; COMMIT;`)

describe('AUDIT: ai sửa dữ liệu, lúc nào, sửa gì (Z-11)', () => {
  test('AUDIT-01 sửa qua GraphQL được ghi người làm, vai trò, cột đổi từ giá trị gì sang gì; cột nhạy cảm chỉ ghi "đã đổi", không chép giá trị', async () => {
    const app = await publishApp({ ...SPEC, fields: [...SPEC.fields, { key: 'ghi_chu', label: 'Ghi chú', type: 'text' }] })
    const secret = `bimat${uid()}`
    const s = (await submit('staff1', app, { so_tien: 7, ghi_chu: secret })).data.insert_submission_one.id
    const [ins] = rows(`select actor_id, actor_role, via, changes ? 'data', changes -> 'data' ->> 'changed', changes -> 'status' ->> 'new' from audit_log where table_name = 'submission' and row_key = '${s}' and op = 'INSERT'`)
    assert.equal(ins, `${await userId('staff1')}|staff|hasura|t|true|running`)
    assert.equal(sql(`select count(*) from audit_log where changes::text like '%${secret}%'`), '0', 'dữ liệu hồ sơ không bị chép vào nhật ký không xóa được')
    assert.equal(sql(`select count(*) from audit_log where table_name = 'submission' and row_key = '${s}' and changes::text like '%submitter_name%' and changes -> 'submitter_name' ->> 'changed' is distinct from 'true'`), '0', 'tên người không bị chép')

    await until(() => sql(`select count(*) from step_autonomy where app_key = '${app}' and step_key = 'truong_phong'`) === '1', 'dòng nấc tự chủ')
    const raise = () => as('director1', 'mutation($k: String!) { update_step_autonomy(where: {app_key: {_eq: $k}, step_key: {_eq: "truong_phong"}}, _set: {level: 2}) { affected_rows } }', { k: app })
    const count = () => Number(sql(`select count(*) from audit_log where table_name = 'step_autonomy' and row_key = '${app}:truong_phong' and op = 'UPDATE'`))
    assert.ok(!(await raise()).errors)
    const [last] = rows(`select actor_id, actor_role, op, changes -> 'level' ->> 'old', changes -> 'level' ->> 'new' from audit_log where table_name = 'step_autonomy' and row_key = '${app}:truong_phong' order by id desc limit 1`)
    assert.equal(last, `${await userId('director1')}|director|UPDATE|1|2`)
    const n = count()
    assert.ok(!(await raise()).errors)
    assert.equal(count(), n, 'sửa mà không đổi giá trị (2 -> 2) không sinh dòng')
  })

  test('AUDIT-02 người duyệt được ghi theo token của họ; việc bridge làm tiếp ghi là workflow-bridge (không nhân danh ai) và mang mã truy vết; cột đổi liên tục do hệ thống (số đo cuối) không sinh dòng', async () => {
    const app = await publishApp()
    const s = (await submit('staff1', app, { so_tien: 3 })).data.insert_submission_one.id
    await waitStatus('manager1', s, { current_step: 'truong_phong' })
    assert.ok(!(await act('manager1', s, 'truong_phong', 'approve')).errors)
    await waitStatus('accountant1', s, { current_step: 'chi_tien' })
    const manager = await userId('manager1')
    assert.equal(sql(`select count(*) from submission_event where submission_id = '${s}' and action = 'approve' and actor_id = '${manager}'`), '1', 'người duyệt: Hasura đặt theo token')
    const [r] = rows(`select actor_id, coalesce(actor_role, '-'), via, trace_id ~ '^[0-9a-f]{32}$' from audit_log where table_name = 'submission' and row_key = '${s}' and op = 'UPDATE'
      and changes -> 'current_step' ->> 'new' = 'chi_tien'`)
    assert.equal(r, 'workflow-bridge|-|bridge|t', 'bước tiếp theo do bridge đặt: ghi đúng là bridge, không mượn tên người duyệt')
    const sensor = sql('select key from sensor limit 1')
    if (sensor) {
      const rowsOf = `select count(*) from audit_log where table_name = 'sensor' and row_key = '${sensor}'` // chỉ đếm dòng của cảm biến này: ca khác chạy song song
      const n = sql(rowsOf)
      sql(`update sensor set last_value = coalesce(last_value, 0) + 1, last_at = now() where key = '${sensor}'`)
      assert.equal(sql(rowsOf), n)
    }
  })

  test('AUDIT-03 (nghịch) nhật ký không sửa, xóa, xóa sạch được, kể cả chủ sở hữu CSDL; sửa lén bằng quyền siêu quản trị bị /audit/verify chỉ đúng dòng', async () => {
    const id = sql('select max(id) from audit_log')
    for (const q of [`update audit_log set actor_id = 'x' where id = ${id}`, `delete from audit_log where id = ${id}`, 'truncate audit_log']) {
      assert.throws(() => sql(q), /chỉ được thêm/, q)
    }
    const verify = async () => (await call('director1', '/audit/verify')).json()
    assert.equal((await verify()).ok, true)
    const original = sql(`select actor_id from audit_log where id = ${id}`)
    tamper("actor_id = 'ke-gian'", `id = ${id}`)
    try {
      const v = await verify()
      assert.equal(v.ok, false)
      assert.deepEqual(v.broken, [{ id: Number(id), problem: 'nội dung dòng bị sửa' }])
    } finally {
      tamper(`actor_id = '${original}'`, `id = ${id}`)
    }
    assert.equal((await verify()).ok, true, 'trả lại đúng giá trị thì chuỗi lại khớp')
    for (const user of ['staff1', 'manager1', 'accountant1']) assert.equal((await call(user, '/audit/verify')).status, 403, user)
  })

  test('AUDIT-05 (nghịch) xóa lén DÒNG CUỐI của một chuỗi bằng quyền siêu quản trị (chuỗi còn lại vẫn khớp) bị phát hiện nhờ mốc neo ngoài CSDL; sự cố được giữ tới khi giám đốc tổ chức default xác nhận', async () => {
    await publishApp() // có thêm ít nhất một dòng audit_log mới để neo
    const release = await holdAuditLock('org:default')
    try {
      const anchor = await (await call('director1', '/audit/anchor', { method: 'POST' })).json()
      const last = String(anchor.heads.audit_log['org:default'].last_id) // đang giữ khóa chuỗi: không dòng nào nối thêm sau mốc
      const row = sql(`select row_to_json(l)::text from audit_log l where id = ${last}`)
      sql(`BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM audit_log WHERE id = ${last}; COMMIT;`)
      try {
        assert.equal(sql('select count(*) from audit_broken()'), '0', 'riêng chuỗi băm không thấy được việc xóa dòng cuối')
        const v = await (await call('director1', '/audit/verify')).json()
        assert.equal(v.ok, false)
        assert.ok(v.problems.some((p) => p.includes('audit_log (org:default)') && p.includes(`mất dòng ${last} đã được neo`)), JSON.stringify(v.problems))
        // Neo lại lúc đang bị xóa: mốc mới ghi sự cố và mang theo mãi, chờ mốc sau không "rửa" được dấu vết.
        const again = await (await call('director1', '/audit/anchor', { method: 'POST' })).json()
        assert.ok(again.problems.length >= 1 && again.incidents.total > again.incidents.acknowledged, JSON.stringify(again.incidents))
      } finally {
        sql(`BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO audit_log OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_record(null::audit_log, '${row.replaceAll("'", "''")}'); COMMIT;`)
      }
    } finally { await release() }
    const after = await (await call('director1', '/audit/verify')).json()
    assert.equal(after.ok, false, 'trả lại đúng dòng nhưng sự cố đã ghi vẫn còn, chưa ai xác nhận')
    assert.ok(after.problems.some((p) => /chưa được giám đốc xác nhận/.test(p)), JSON.stringify(after.problems))
    assert.equal((await call('directorb1', '/audit/anchor?ack=1', { method: 'POST' })).status, 403, 'giám đốc tổ chức khác không xác nhận được')
    assert.equal((await call('director1', '/audit/anchor?ack=1', { method: 'POST' })).status, 200)
    assert.equal((await (await call('director1', '/audit/verify')).json()).ok, true, 'giám đốc default xác nhận thì hết sự cố')
  })

  // Bridge tự neo ANCHOR_INTERVAL_S (60) giây sau lần neo tay. Máy chậm làm ca chạy lâu hơn thế thì mốc tự động rơi vào lúc dòng đang
  // bị sửa: hệ thống ghi đúng việc sửa thành sự cố trong mốc đó (đã ký) và giữ tới khi giám đốc xác nhận. Cả hai cách đều là đã phát hiện.
  const tampered = (p) => p.includes('audit_log (org:default)') && p.includes('bị sửa sau khi neo')
  const unacked = (v) => {
    const i = v.anchor?.incidents ?? {}
    return (i.total ?? 0) > (i.acknowledged ?? 0) ? (i.last ?? []).filter((x) => !i.ack_at || x.at > i.ack_at).flatMap((x) => x.problems) : []
  }
  test('AUDIT-07 (nghịch) sửa một dòng GIỮA chuỗi, tính lại mọi mã băm phía sau, rồi ghi đè mốc bằng khóa S3 của bridge: /audit/verify vẫn báo lỗi', async () => {
    await publishApp()
    const chain = 'org:default'
    assert.equal((await (await call('director1', '/audit/verify')).json()).ok, true, 'trước khi sửa thì khớp')
    const anchor = await (await call('director1', '/audit/anchor', { method: 'POST' })).json() // neo xong, tự động chờ đủ một chu kỳ mới neo tiếp
    const head = anchor.heads.audit_log[chain]
    const middle = sql(`select id from audit_log where chain = '${chain}' and id < ${head.last_id} order by id desc limit 1`)
    assert.ok(middle, 'chuỗi có dòng nằm trước dòng đã neo')
    const original = sql(`select actor_id from audit_log where id = ${middle}`)
    try {
      rewrite(chain, middle, 'ke-gian')
      assert.equal(sql('select count(*) from audit_broken()'), '0', 'chuỗi tính lại khớp hoàn toàn: riêng chuỗi băm không thấy gì')
      const v1 = await (await call('director1', '/audit/verify')).json()
      assert.equal(v1.ok, false)
      assert.ok(v1.problems.some(tampered) || unacked(v1).some(tampered), `mốc cũ còn nguyên thì lộ: ${JSON.stringify(v1.problems)} ${JSON.stringify(v1.anchor.incidents)}`)
      // Kẻ sửa tiếp tục: dùng khóa S3 của bridge ghi đè đối tượng mốc cho khớp CSDL vừa sửa, giữ nguyên chữ ký và chứng thư cũ.
      const forgedHash = sql(`select entry_hash from audit_log where id = ${head.last_id}`)
      const v2 = JSON.parse(inBridge(`
        ${S3}
        const path = '/' + bucket + '/${anchor.s3_key}'
        const original = await (await s3fetch(path, { target })).text()
        const forged = JSON.parse(original)
        const body = JSON.parse(forged.doc)
        body.heads.audit_log[${JSON.stringify(chain)}].hash = ${JSON.stringify(forgedHash)}
        forged.doc = JSON.stringify(body)
        await s3fetch(path, { method: 'PUT', body: JSON.stringify(forged), target })
        try { console.log(JSON.stringify(await (await fetch('http://localhost:3000/audit/verify', { headers: { authorization: ${JSON.stringify(await directorToken())} } })).json())) }
        finally { await s3fetch(path, { method: 'PUT', body: original, target }) }`))
      assert.equal(v2.ok, false)
      assert.ok(v2.problems.some((p) => p.includes(anchor.s3_key) && /chữ ký mốc neo không khớp nội dung/.test(p)), `mốc bị ghi đè phải lộ chữ ký sai: ${JSON.stringify(v2.problems)}`)
    } finally {
      rewrite(chain, middle, original)
    }
    assert.equal(sql('select count(*) from audit_broken()'), '0')
    assert.equal(sql(`select actor_id from audit_log where id = ${middle}`), original, 'trả lại đúng dòng')
    // Sự cố do mốc tự động ghi lúc dòng đang bị sửa (xem unacked) phải đúng là việc sửa này; giám đốc xác nhận rồi mới so lần cuối.
    const after = await (await call('director1', '/audit/verify')).json()
    if (unacked(after).length) {
      assert.ok(unacked(after).every(tampered), `chỉ được có sự cố của chính việc sửa này: ${JSON.stringify(after.anchor.incidents)}`)
      assert.equal((await call('director1', '/audit/anchor?ack=1', { method: 'POST' })).status, 200)
    }
    assert.equal((await (await call('director1', '/audit/verify')).json()).ok, true, 'trả lại đúng dòng và đúng mốc thì khớp')
  })

  test('AUDIT-08 (nghịch) xóa mốc mới nhất trên kho S3 bằng khóa của bridge: /audit/verify báo thiếu mốc (CSDL vẫn còn bản)', { timeout: 120_000 }, async () => {
    await publishApp()
    assert.equal((await (await call('director1', '/audit/verify')).json()).ok, true)
    const anchor = await (await call('director1', '/audit/anchor', { method: 'POST' })).json()
    await wait(16_000) // mốc vừa ghi (dưới 15 giây) chưa tính là lệch: đang ghi dở
    const v = JSON.parse(inBridge(`
      ${S3}
      const path = '/' + bucket + '/${anchor.s3_key}'
      const original = await (await s3fetch(path, { target })).text()
      await s3fetch(path, { method: 'DELETE', target })
      try { console.log(JSON.stringify(await (await fetch('http://localhost:3000/audit/verify', { headers: { authorization: ${JSON.stringify(await directorToken())} } })).json())) }
      finally { await s3fetch(path, { method: 'PUT', body: original, target }) }`))
    assert.equal(v.ok, false)
    assert.ok(v.problems.some((p) => /kho S3 mốc neo: thiếu mốc mới nhất/.test(p)), JSON.stringify(v.problems))
    assert.equal((await (await call('director1', '/audit/verify')).json()).ok, true, 'trả lại mốc thì hết lỗi')
  })

  test('AUDIT-09 hai tổ chức ghi song song không chờ nhau (mỗi tổ chức một chuỗi và một khóa), cả hai chuỗi vẫn nguyên vẹn', async () => {
    const release = await holdAuditLock('org:default') // như một giao dịch ghi của tổ chức default đang chạy lâu
    try {
      const started = Date.now()
      sql("update org set name = name || '!' where id = 'orgb'; update org set name = rtrim(name, '!') where id = 'orgb'")
      assert.ok(Date.now() - started < 20_000, 'tổ chức B ghi xong dù chuỗi của default đang bị giữ')
      assert.throws(() => sql("set statement_timeout = 1500; update org set name = name || '!' where id = 'default'"), /timeout/, 'cùng tổ chức thì phải xếp hàng sau khóa')
    } finally { await release() }
    assert.equal(sql("select name from org where id = 'default' and name like '%!'"), '', 'ca xếp hàng bị hủy, không đổi gì')
    assert.ok(Number(sql("select count(*) from audit_log where chain = 'org:orgb' and table_name = 'org'")) >= 2, 'dòng của B nằm ở chuỗi riêng của B')
    assert.equal(sql('select count(*) from audit_broken()'), '0', 'mọi chuỗi vẫn nguyên vẹn')
    const v = await (await call('director1', '/audit/verify')).json()
    assert.deepEqual(v.broken, [])
  })

  test('AUDIT-10 (nghịch) giám đốc tổ chức khác không thấy đầu chuỗi của bên khác và không neo tay được', async () => {
    const res = await call('directorb1', '/audit/verify')
    assert.equal(res.status, 200)
    const v = await res.json()
    assert.deepEqual(Object.keys(v).sort(), ['anchored_at', 'ok', 'rows'])
    assert.equal((await call('directorb1', '/audit/anchor', { method: 'POST' })).status, 403)
    for (const user of ['staff1', 'manager1']) assert.equal((await call(user, '/audit/anchor', { method: 'POST' })).status, 403, user)
  })

  test('AUDIT-06 bridge ghi thay người dùng bằng đúng quyền của họ trong Hasura (backend_only), không bằng SET LOCAL; người dùng không gọi thẳng được lệnh ghi đó', async () => {
    const { readFileSync, readdirSync } = await import('node:fs')
    const repair = await publishApp(JSON.parse(readFileSync(new URL('../library/iot/sua_chua.json', import.meta.url), 'utf8')).spec)
    const key = `audit_${uid()}`
    const r = await call('director1', '/sensors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, name: 'Tủ đông', unit: 'C', threshold: 8, direction: 'above', repair_app: repair }) })
    assert.equal(r.status, 201, await r.clone().text())
    const [a] = rows(`select actor_id, actor_role, via, org_id from audit_log where table_name = 'sensor' and row_key = '${key}' and op = 'INSERT'`)
    assert.equal(a, `${await userId('director1')}|director|bridge|default`, 'người làm là giám đốc, quyền do Hasura kiểm, đi qua bridge')
    assert.equal(sql(`select owner_id from sensor where key = '${key}'`), await userId('director1'), 'chủ sở hữu do Hasura đặt theo phiên')
    const direct = await as('director1', `mutation { insert_sensor(objects: [{key: "x_${uid()}", name: "x", threshold: 1, direction: "above", repair_app: "${repair}", token_hash: "${'0'.repeat(64)}"}]) { affected_rows } }`)
    assert.ok(direct.errors, 'gọi thẳng GraphQL bằng token không thấy lệnh ghi backend_only (không vượt được kiểm tra của bridge)')
    const dir = new URL('../services/workflow-bridge/', import.meta.url)
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js') && !n.endsWith('.test.js'))) {
      assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /SET LOCAL|set_config\(/i, `${f} không tự đặt người làm cho phiên CSDL`)
    }
  })

  test('AUDIT-04 (nghịch) chỉ giám đốc xem lịch sử, và chỉ của tổ chức mình (API và GraphQL)', async () => {
    const app = await publishApp()
    const path = `/audit?table=app&key=${app}`
    const mine = await (await call('director1', path)).json()
    assert.ok(mine.some((r) => r.op === 'INSERT'), 'giám đốc thấy lúc quy trình được tạo')
    assert.deepEqual(await (await call('directorb1', path)).json(), [], 'giám đốc tổ chức khác không thấy gì')
    for (const user of ['staff1', 'manager1']) assert.equal((await call(user, path)).status, 403, user)
    assert.equal((await call('director1', '/audit?table=app')).status, 400, 'thiếu khóa')
    assert.equal((await call('director1', "/audit?table=app';drop&key=x")).status, 400, 'tên bảng lạ')
    const q = '{ audit_log(limit: 5) { id table_name org_id } }'
    assert.ok((await as('staff1', q)).errors, 'nhân viên không truy vấn được audit_log qua GraphQL')
    const b = (await as('directorb1', `{ audit_log(where: {table_name: {_eq: "app"}, row_key: {_eq: "${app}"}}) { id } }`)).data.audit_log
    assert.deepEqual(b, [])
    assert.ok((await as('director1', `{ audit_log(where: {table_name: {_eq: "app"}, row_key: {_eq: "${app}"}}) { id } }`)).data.audit_log.length >= 1)
  })
})

describe('LINEAGE: một hồ sơ đi đâu, từ khi nào (Z-11)', () => {
  test('LINEAGE-01 dòng đời hồ sơ: tạo, ai duyệt (có chữ ký số), bridge đổi trạng thái, xuống kho lạnh ở tệp nào kèm mã băm, mã truy vết để mở Jaeger', { timeout: 180_000 }, async () => {
    const app = await publishApp({ ...SPEC, fields: [...SPEC.fields, { key: 'ghi_chu', label: 'Ghi chú', type: 'text' }] })
    const secret = `bimat${uid()}`
    const s = (await submit('staff1', app, { so_tien: 9, ghi_chu: secret })).data.insert_submission_one.id
    await waitStatus('manager1', s, { current_step: 'truong_phong' })
    assert.ok(!(await act('manager1', s, 'truong_phong', 'approve')).errors)
    await waitStatus('accountant1', s, { current_step: 'chi_tien' })
    assert.ok(!(await act('accountant1', s, 'chi_tien', 'done')).errors)
    await waitStatus('staff1', s, { status: 'approved' })
    await until(async () => { const r = await call('director1', '/archive?days=0', { method: 'POST' }); return r.status === 200 && sql(`select count(*) from cold_item where submission_id = '${s}'`) === '1' }, 'hồ sơ xuống kho lạnh', 90_000)
    const res = await call('director1', `/lineage/submission/${s}`)
    assert.equal(res.status, 200)
    const l = await res.json()
    const what = l.timeline.map((t) => t.what)
    assert.equal(what[0], 'INSERT submission')
    assert.ok(what.includes('approve bước truong_phong') && what.includes('done bước chi_tien'))
    assert.ok(l.events.every((e) => e.signed), 'mỗi lần duyệt có chữ ký số')
    assert.ok(l.timeline.some((t) => t.what === 'UPDATE submission' && t.columns.includes('status') && t.via === 'bridge'))
    assert.match(l.archive.object_key, /^default\//)
    assert.match(l.archive.object_sha256, /^[0-9a-f]{64}$/)
    assert.ok(what.some((w) => w.startsWith('chuyển xuống kho lạnh')))
    assert.ok(l.traces.length >= 1 && l.traces.every((t) => /^[0-9a-f]{32}$/.test(t.trace_id) && t.jaeger.endsWith(t.trace_id)))
    const times = l.timeline.map((t) => new Date(t.at).getTime())
    assert.deepEqual(times, [...times].sort((a, b) => a - b), 'dòng thời gian theo thứ tự')
    assert.ok(!JSON.stringify(l).includes(secret), 'không trả dữ liệu hồ sơ')
  })

  test('LINEAGE-02 (nghịch) chỉ giám đốc cùng tổ chức xem được; hồ sơ tổ chức khác như không tồn tại; mã sai dạng bị từ chối', async () => {
    const app = await publishApp()
    const s = (await submit('staff1', app, { so_tien: 1 })).data.insert_submission_one.id
    assert.equal((await call('director1', `/lineage/submission/${s}`)).status, 200)
    assert.equal((await call('directorb1', `/lineage/submission/${s}`)).status, 404)
    for (const user of ['staff1', 'manager1', 'accountant1']) assert.equal((await call(user, `/lineage/submission/${s}`)).status, 403, user)
    assert.equal((await call('director1', '/lineage/submission/khong-phai-uuid')).status, 400)
    assert.equal((await call('director1', `/lineage/submission/${s.replace(/.$/, s.endsWith('0') ? '1' : '0')}`)).status, 404)
    assert.equal((await fetch(`${GW}/lineage/submission/${s}`)).status, 401, 'không token bị cổng chặn')
  })
})
