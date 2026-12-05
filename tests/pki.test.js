// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Chữ ký số (PKI phần mềm) cho phê duyệt: mỗi hành động duyệt của người được ký bằng chứng thư X.509
// do CA của tổ chức cấp; chữ ký bất biến và kiểm chứng lại được. Mã ca: PKI-xx.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { X509Certificate, createVerify } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GW, ROLE, login, publishApp, submit, act, waitStatus, until, as, sql, run, gwFetch } from './lib.js'

const ONE_STEP = { fields: [{ key: 'so_tien', label: 'Số tiền', type: 'number', required: true }], steps: [{ key: 'truong_phong', name: 'Trưởng phòng duyệt', role: 'manager' }] }
const call = async (user, path, init = {}) => gwFetch(`${GW}${path}`, { ...init, headers: { authorization: `Bearer ${await login(user)}`, 'x-hasura-role': ROLE[user], ...init.headers } })

describe('PKI: chữ ký số cho phê duyệt', () => {
  let subA
  let subB
  let eventA

  test('PKI-01 duyệt xong thì sự kiện có chữ ký; kiểm chứng trả về hợp lệ', async () => {
    const app = await publishApp(ONE_STEP)
    subA = (await submit('staff1', app, { so_tien: 5_000_000 })).data.insert_submission_one.id
    await waitStatus('manager1', subA, { current_step: 'truong_phong' })
    assert.ok(!(await act('manager1', subA, 'truong_phong', 'approve', 'Đồng ý')).errors)
    await waitStatus('staff1', subA, { status: 'approved' })
    eventA = await until(() => sql(`select e.id from submission_event e join event_signature s on s.event_id = e.id where e.submission_id = '${subA}'`) || false, 'chữ ký của sự kiện duyệt')
    const v = await (await call('manager1', `/signatures/verify?submission=${subA}`)).json()
    const signed = v.filter((e) => e.signed)
    assert.ok(signed.length >= 1)
    for (const e of signed) assert.equal(e.valid, true, JSON.stringify(e))
    assert.equal(signed[0].action, 'approve')
  })

  test('PKI-02 chứng thư X.509 thật: do CA của tổ chức cấp, đúng người ký, chữ ký kiểm chứng được bằng thư viện mật mã chuẩn', () => {
    const [cert, payload, signature] = sql(`select s.cert_pem || '~~' || s.payload || '~~' || s.signature from event_signature s where s.event_id = ${eventA}`).split('~~')
    const leaf = new X509Certificate(cert)
    // Tổ chức có thể có nhiều CA (CA mới khi chuyển khóa sang HSM, dòng 'ca:default#n'): đúng MỘT CA của tổ chức ký chứng thư này.
    const cas = sql("select string_agg(cert_pem, '~~' order by created_at) from pki_key where subject = 'ca:default' or subject like 'ca:default#%'").split('~~')
    const issuers = cas.map((pem) => new X509Certificate(pem)).filter((c) => leaf.verify(c.publicKey))
    assert.equal(issuers.length, 1, 'chứng thư người ký không do CA của tổ chức cấp')
    const root = issuers[0]
    assert.ok(root.ca && !leaf.ca)
    assert.equal(leaf.issuer.includes('DX-Lab CA default'), true)
    const check = (text) => createVerify('sha256').update(text).verify(leaf.publicKey, Buffer.from(signature, 'base64'))
    assert.equal(check(payload), true)
    assert.equal(check(payload.replace('approve', 'reject')), false, 'sửa nội dung mà chữ ký vẫn đúng')
    assert.equal(JSON.parse(payload).submission, subA)
  })

  test('PKI-03 chữ ký và khóa chỉ thêm, không sửa hay xóa; khóa riêng luôn được mã hóa và không mở qua API', async () => {
    const bad = (q) => assert.throws(() => sql(q), 'phải bị chặn')
    bad(`update event_signature set signature = 'x' where event_id = ${eventA}`)
    bad(`delete from event_signature where event_id = ${eventA}`)
    bad('truncate event_signature')
    bad(`update pki_key set cert_pem = 'x' where subject = 'ca:default'`)
    bad(`delete from pki_key where subject = 'ca:default'`)
    // 'v1:' khóa riêng đã mã hóa; 'hsm:' chỉ là nhãn của khóa nằm trong HSM (profile hsm). Không bao giờ có khóa trần.
    assert.equal(sql(`select count(*) from pki_key where (key_enc not like 'v1:%' and key_enc !~ '^hsm:') or key_enc like '%PRIVATE KEY%'`), '0')
    const r = await as('director1', '{ pki_key { subject } }')
    assert.ok(r.errors, 'bảng khóa không được mở qua Hasura')
  })

  test('PKI-04 mỗi tổ chức một CA riêng; tải được chứng thư CA của tổ chức mình', async () => {
    const appB = await publishApp(ONE_STEP, 'managerb1')
    subB = (await submit('staffb1', appB, { so_tien: 1 })).data.insert_submission_one.id
    await waitStatus('managerb1', subB, { current_step: 'truong_phong' })
    assert.ok(!(await act('managerb1', subB, 'truong_phong', 'approve')).errors)
    await until(() => sql(`select 1 from event_signature s join submission_event e on e.id = s.event_id where e.submission_id = '${subB}'`) || false, 'chữ ký của tổ chức B')
    const [a, b] = await Promise.all([call('director1', '/pki/ca'), call('directorb1', '/pki/ca')])
    assert.equal(a.status, 200)
    const certA = new X509Certificate(await a.text())
    const certB = new X509Certificate(await b.text())
    assert.notEqual(certA.fingerprint256, certB.fingerprint256)
    assert.ok(certB.subject.includes('orgb'))
    assert.equal(sql(`select count(*) from pki_key where kind = 'ca'`) >= 2, true)
  })

  test('PKI-05 cách ly: người ngoài tổ chức không đọc được chữ ký và không kiểm chứng được hồ sơ của B', async () => {
    const sigs = (await as('manager1', 'query($s: uuid!) { event_signature(where: {event: {submission_id: {_eq: $s}}}) { event_id } }', { s: subB })).data.event_signature
    assert.equal(sigs.length, 0, 'tổ chức A đọc được chữ ký của B')
    const mine = (await as('managerb1', 'query($s: uuid!) { event_signature(where: {event: {submission_id: {_eq: $s}}}) { event_id } }', { s: subB })).data.event_signature
    assert.ok(mine.length >= 1)
    const v = await (await call('manager1', `/signatures/verify?submission=${subB}`)).json()
    assert.equal(v.filter((e) => e.signed).length, 0)
  })

  test('PKI-06 không có token thì cổng API chặn; mã hồ sơ sai bị từ chối', async () => {
    assert.equal((await fetch(`${GW}/pki/ca`)).status, 401)
    assert.equal((await fetch(`${GW}/signatures/verify?submission=${subA}`)).status, 401)
    assert.equal((await call('manager1', '/signatures/verify?submission=khong-phai-uuid')).status, 400)
  })

  test('PKI-07 hành động của AI không bị ký thay người', () => {
    assert.equal(sql(`select count(*) from event_signature s join submission_event e on e.id = s.event_id where e.actor_id = 'ai'`), '0')
  })

  test('PKI-08 thu hồi chứng thư: chỉ giám đốc của tổ chức; CRL do CA ký liệt kê đúng chứng thư; chữ ký cũ vẫn hợp lệ, lần ký sau dùng chứng thư mới', async () => {
    const manager = JSON.parse(Buffer.from((await login('manager1')).split('.')[1], 'base64url')).sub
    const certBefore = sql(`select s.cert_pem from event_signature s where s.event_id = ${eventA}`) + '\n'
    const serial = new X509Certificate(certBefore).serialNumber.replace(/^0+(?=.)/, '')
    const revoke = (user, body) => call(user, '/pki/revoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal((await revoke('manager1', { user_id: manager })).status, 403, 'trưởng phòng không thu hồi được')
    assert.equal((await revoke('directorb1', { user_id: manager })).status, 404, 'giám đốc tổ chức B không thu hồi được người của A')
    const r = await revoke('director1', { user_id: manager, reason: 'keyCompromise' })
    assert.equal(r.status, 200)
    assert.ok((await r.json()).serials.includes(serial.toLowerCase()))
    assert.throws(() => sql(`delete from pki_revocation where serial = '${serial.toLowerCase()}'`), 'thu hồi không gỡ được')
    // CRL: kiểm độc lập bằng OpenSSL với chứng thư CA tải từ API.
    const dir = mkdtempSync(join(tmpdir(), 'crl-'))
    try {
      writeFileSync(join(dir, 'crl.pem'), await (await call('director1', '/pki/crl')).text())
      writeFileSync(join(dir, 'ca.pem'), await (await call('director1', '/pki/ca')).text())
      const out = spawnSync('openssl', ['crl', '-in', join(dir, 'crl.pem'), '-CAfile', join(dir, 'ca.pem'), '-noout', '-text'], { encoding: 'utf8' })
      assert.equal(out.status, 0, out.stderr)
      assert.match(out.stderr + out.stdout, /verify OK/)
      assert.match(out.stdout, new RegExp(`Serial Number: 0*${serial}\\b`, 'i'))
      assert.match(out.stdout, /Key Compromise/)
      const crlB = await (await call('directorb1', '/pki/crl')).text()
      writeFileSync(join(dir, 'crlb.pem'), crlB)
      const outB = spawnSync('openssl', ['crl', '-in', join(dir, 'crlb.pem'), '-noout', '-text'], { encoding: 'utf8' })
      assert.doesNotMatch(outB.stdout, new RegExp(serial, 'i'), 'CRL của tổ chức B không lẫn chứng thư của A')
    } finally { rmSync(dir, { recursive: true, force: true }) }
    // Chữ ký làm trước lúc thu hồi vẫn hợp lệ.
    for (const e of (await (await call('manager1', `/signatures/verify?submission=${subA}`)).json()).filter((x) => x.signed)) assert.equal(e.valid, true, JSON.stringify(e))
    // Lần duyệt sau: chứng thư mới (không nằm trong CRL), chữ ký hợp lệ.
    const app = await publishApp(ONE_STEP)
    const s = (await submit('staff1', app, { so_tien: 1 })).data.insert_submission_one.id
    await waitStatus('manager1', s, { current_step: 'truong_phong' })
    assert.ok(!(await act('manager1', s, 'truong_phong', 'approve')).errors)
    const certAfter = await until(() => sql(`select s.cert_pem from event_signature s join submission_event e on e.id = s.event_id where e.submission_id = '${s}'`) || false, 'chữ ký sau khi thu hồi')
    assert.notEqual(new X509Certificate(certAfter + '\n').serialNumber, new X509Certificate(certBefore).serialNumber, 'phải dùng chứng thư mới')
    for (const e of (await (await call('manager1', `/signatures/verify?submission=${s}`)).json()).filter((x) => x.signed)) assert.equal(e.valid, true, JSON.stringify(e))
  })
})

// Khóa ký số trong HSM (profile hsm, infra/hsm): chạy sau khi bật HSM_URL, HSM_TOKEN, HSM_PIN, HSM_SO_PIN và --profile hsm (xem ci.yml).
// Mã ca: HSM-xx. Hệ thống đã ký bằng khóa phần mềm từ trước (các ca PKI ở trên) nên đây cũng là ca chuyển từ khóa phần mềm sang HSM.
const HSM = { skip: process.env.HSM_OPTIONAL ? false : 'đặt HSM_OPTIONAL=1 sau khi bật profile hsm và HSM_URL=http://hsm:8100' }
/** Chạy một đoạn Node trong container, in JSON ra; dùng để gọi trạm HSM từ bên trong mạng Docker. */
const inService = (service, script) => JSON.parse(run('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', 'exec', '-T', service, 'node', '--input-type=module', '-e', script]).trim())
const hsmGet = (path, auth = 'process.env.HSM_TOKEN') => inService('workflow-bridge', `
  try { const r = await fetch('http://hsm:8100${path}', { headers: { authorization: 'Bearer ' + ${auth} } }); console.log(JSON.stringify({ status: r.status, body: await r.json() })) }
  catch (err) { console.log(JSON.stringify({ error: err.cause?.code ?? err.message })) }`)

describe('HSM: khóa ký số nằm trong HSM (PKCS#11, SoftHSM2)', () => {
  let sub
  test('HSM-01 duyệt sau khi bật HSM: CA mới và chứng thư người ký mới có khóa trong HSM; CSDL chỉ giữ nhãn khóa, không còn khóa riêng', HSM, async () => {
    const app = await publishApp(ONE_STEP)
    sub = (await submit('staff1', app, { so_tien: 7_000_000 })).data.insert_submission_one.id
    await waitStatus('manager1', sub, { current_step: 'truong_phong' })
    assert.ok(!(await act('manager1', sub, 'truong_phong', 'approve', 'Ký trong HSM')).errors)
    await until(() => sql(`select 1 from event_signature s join submission_event e on e.id = s.event_id where e.submission_id = '${sub}'`) || false, 'chữ ký HSM')
    const fp = sql(`select s.cert_fingerprint from event_signature s join submission_event e on e.id = s.event_id where e.submission_id = '${sub}'`)
    const [subject, keyEnc] = sql(`select subject, key_enc from pki_key where cert_pem = (select cert_pem from event_signature where cert_fingerprint = '${fp}' limit 1)`).split('|')
    assert.match(subject, /^user:default:/)
    assert.match(keyEnc, /^hsm:user:default:/, 'chứng thư người ký: khóa nằm trong HSM')
    const ca = sql("select key_enc from pki_key where subject = 'ca:default' or subject like 'ca:default#%' order by created_at desc limit 1")
    assert.match(ca, /^hsm:ca:default/, 'CA hiện tại của tổ chức: khóa nằm trong HSM')
    const key = hsmGet(`/keys/${encodeURIComponent(keyEnc.slice(4))}`)
    assert.equal(key.status, 200)
    assert.equal(key.body.sensitive, true)
    assert.equal(key.body.extractable, false, 'khóa không xuất ra được khỏi HSM')
    assert.equal(key.body.never_extractable, true)
  })

  test('HSM-02 chữ ký do HSM ký kiểm hợp lệ theo chuỗi chứng thư; chữ ký cũ (khóa phần mềm, CA cũ) vẫn hợp lệ', HSM, async () => {
    for (const s of [sub, sql("select e.submission_id from submission_event e join event_signature s on s.event_id = e.id join pki_key k on k.cert_pem = s.cert_pem where k.org_id = 'default' and k.key_enc like 'v1:%' limit 1")]) {
      const v = await (await call('manager1', `/signatures/verify?submission=${s}`)).json()
      const signed = v.filter((e) => e.signed)
      assert.ok(signed.length >= 1, s)
      for (const e of signed) assert.equal(e.valid, true, JSON.stringify(e))
    }
    const ca = await (await call('director1', '/pki/ca')).text()
    assert.match(ca, /BEGIN CERTIFICATE/)
    assert.equal(new X509Certificate(ca).fingerprint256, new X509Certificate(sql("select cert_pem from pki_key where subject like 'ca:default%' order by created_at desc limit 1") + '\n').fingerprint256, '/pki/ca trả CA hiện tại (trong HSM)')
  })

  test('HSM-03 (nghịch) trạm HSM: thiếu hay sai token bị 401; không có lệnh xuất khóa; container khác ngoài bridge không tới được; không công bố cổng', HSM, () => {
    assert.equal(hsmGet('/keys/ca:default', "'sai-token'").status, 401)
    assert.equal(hsmGet('/keys/ca:default', "''").status, 401)
    assert.equal(hsmGet('/export/ca:default').status, 404)
    const fromWeb = run('docker', ['compose', 'exec', '-T', 'web', 'sh', '-c', 'wget -q -T 3 -O- http://hsm:8100/healthz 2>&1 || echo KHONG_TOI'], { stdio: ['ignore', 'pipe', 'pipe'] })
    assert.match(fromWeb, /KHONG_TOI|bad address|timed out/i, 'container web không tới được HSM')
    const ports = run('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', 'ps', 'hsm', '--format', '{{.Publishers}}'])
    assert.doesNotMatch(ports, /PublishedPort:[1-9]/, 'không cổng nào ra máy chủ')
  })

  test('HSM-04 mốc neo chuỗi băm ký bằng khóa neo trong HSM; /audit/verify vẫn khớp (mốc cũ ký bằng khóa phần mềm trước lúc thay vẫn hợp lệ)', HSM, async () => {
    const anchor = await (await call('director1', '/audit/anchor', { method: 'POST' })).json()
    assert.ok(anchor.s3_key, JSON.stringify(anchor))
    assert.match(sql("select key_enc from pki_key where subject like 'anchor%' order by created_at desc limit 1"), /^hsm:anchor/)
    const v = await (await call('director1', '/audit/verify')).json()
    assert.equal(v.ok, true, JSON.stringify(v.problems))
  })
})
