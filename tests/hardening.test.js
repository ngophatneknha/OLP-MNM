// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cứng hóa vận hành (nhật ký, NATS, migration). Ca tĩnh luôn chạy; ca cần hệ thống thật có điều kiện bật ghi ở từng ca.
//   L8: scripts/migrate.sh chạy mỗi tệp trong một giao dịch (ca thật dùng psql cục bộ khi đặt MIGRATE_TEST_PG=1 và PGHOST/PGPORT/PGUSER)
//   L11: cổng giám sát NATS 8222 chỉ trong container
//   M4: tài khoản NATS reader chỉ có quyền tối thiểu (ca tĩnh đọc nats.conf; ca thật cần STREAM_OPTIONAL=1 và profile stream)
//   M3: Vector không gắn docker.sock, proxy ổ cắm Docker chỉ cho đọc (HARDEN_LOGS=1 sau khi bật profile logs để thử 403 thật)
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { run, ROOT } from './lib.js'

const compose = (...profiles) => JSON.parse(run('docker', ['compose', '--env-file', '.env.example', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', ...profiles.flatMap((p) => ['--profile', p]), 'config', '--format', 'json'], { stdio: ['ignore', 'pipe', 'ignore'] })).services

describe('HARDEN M3: Vector đọc nhật ký qua proxy chỉ đọc, không gắn docker.sock', () => {
  const svc = compose('logs')
  const mounts = (name) => (svc[name].volumes ?? []).map((v) => String(v.source))
  test('HARDEN-01 Vector không gắn docker.sock, dùng DOCKER_HOST tới proxy', () => {
    assert.ok(!mounts('vector').some((s) => s.includes('docker.sock')), 'Vector còn gắn docker.sock')
    assert.equal(svc.vector.environment.DOCKER_HOST, 'tcp://docker-socket-proxy:2375')
  })
  test('HARDEN-02 (nghịch) chỉ proxy gắn docker.sock, POST tắt, không có dịch vụ nào khác gắn', () => {
    const holders = Object.keys(svc).filter((n) => mounts(n).some((s) => s.includes('docker.sock')))
    assert.deepEqual(holders, ['docker-socket-proxy'])
    const env = svc['docker-socket-proxy'].environment
    assert.equal(env.POST, '0')
    for (const k of ['EXEC', 'BUILD', 'IMAGES', 'VOLUMES', 'NETWORKS', 'SECRETS', 'SERVICES', 'SWARM', 'SYSTEM', 'INFO']) assert.notEqual(env[k], '1', `${k} phải tắt`)
    assert.ok(svc['docker-socket-proxy'].volumes.every((v) => v.read_only))
    assert.match(svc['docker-socket-proxy'].image, /:v?\d+\.\d+\.\d+$/, 'image phải ghim đủ ba số')
    assert.ok(!svc['docker-socket-proxy'].ports, 'proxy không công bố cổng ra máy chủ')
  })
  test('HARDEN-03 proxy nằm trên mạng nội bộ riêng (internal), không chung mạng với các dịch vụ khác', () => {
    assert.deepEqual(Object.keys(svc['docker-socket-proxy'].networks), ['logsnet'])
    const nets = JSON.parse(run('docker', ['compose', '--env-file', '.env.example', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', '--profile', 'logs', 'config', '--format', 'json'], { stdio: ['ignore', 'pipe', 'ignore'] })).networks
    assert.equal(nets.logsnet.internal, true)
  })
  test('HARDEN-04 (nghịch, hệ thống thật) proxy từ chối POST /containers/create bằng 403, vẫn cho GET /containers/json', { skip: process.env.HARDEN_LOGS ? false : 'đặt HARDEN_LOGS=1 sau khi bật profile logs' }, () => {
    const base = ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', '--profile', 'logs', 'exec', '-T', 'vector', 'sh', '-c']
    const code = (cmd) => run('docker', [...base, cmd]).trim()
    // Ảnh vector (alpine) có nc của busybox: gửi thẳng yêu cầu HTTP tới proxy.
    const post = code(`printf 'POST /containers/create HTTP/1.0\\r\\nContent-Length: 2\\r\\n\\r\\n{}' | nc docker-socket-proxy 2375 | head -1`)
    assert.match(post, /403/)
    // Giữ chiều gửi mở thêm 1 giây: nc của busybox đóng ngay khi hết đầu vào, HAProxy coi là bên gọi bỏ ngang và trả 400.
    const get = code(`(printf 'GET /containers/json HTTP/1.0\\r\\n\\r\\n'; sleep 1) | nc docker-socket-proxy 2375 | head -1`)
    assert.match(get, /200/)
  })
})

describe('HARDEN M4: tài khoản NATS reader quyền tối thiểu', () => {
  const conf = readFileSync(join(ROOT, 'infra/nats/nats.conf'), 'utf8')
  const block = (user) => conf.slice(conf.indexOf(`user: ${user}`)).split(/\n\s{4}\}/)[0]
  const reader = block('reader')
  test('HARDEN-05 (nghịch) reader không có CONSUMER.DELETE, STREAM.MSG.GET hay CONSUMER.*.DX.> rộng', () => {
    assert.ok(!/MSG\.GET/.test(reader), 'reader còn đọc thẳng tin của mọi tổ chức')
    assert.ok(!/CONSUMER\.\*\.DX/.test(reader), 'reader còn ký tự đại diện trên loại lệnh consumer (gồm DELETE)')
    assert.ok(!/DELETE|PURGE|STREAM\.(CREATE|UPDATE|DELETE)/.test(reader))
  })
  test('HARDEN-06 reader có đúng các lệnh consumer cần dùng và hộp thư riêng, không nghe _INBOX.>', () => {
    for (const need of ['CONSUMER.CREATE.DX', 'CONSUMER.INFO.DX.>', 'CONSUMER.MSG.NEXT.DX.>', 'JS.ACK.DX.>']) assert.ok(reader.includes(need), need)
    assert.match(reader, /subscribe: \["dx\.>", "_INBOX_reader\.>"\]/)
    assert.ok(!/"_INBOX\.>"/.test(reader))
    assert.match(block('bridge'), /"_INBOX\.>"/, 'khối bridge không thuộc mục này, phải giữ nguyên')
  })
})

describe('HARDEN L11: cổng giám sát NATS chỉ trong container', () => {
  test('HARDEN-10 nats.conf chỉ cho 8222 lắng nghe ở 127.0.0.1; compose không công bố 8222; healthcheck vẫn gọi 127.0.0.1:8222', () => {
    const conf = readFileSync(join(ROOT, 'infra/nats/nats.conf'), 'utf8')
    assert.match(conf, /^http: 127\.0\.0\.1:8222$/m)
    assert.ok(!/^http: (0\.0\.0\.0:)?8222$/m.test(conf), 'cổng giám sát mở ra mọi giao diện')
    const nats = compose('stream').nats
    assert.ok(!(nats.ports ?? []).some((p) => String(p.target) === '8222' || String(p.published) === '8222'), 'compose công bố 8222')
    assert.match(nats.healthcheck.test.join(' '), /127\.0\.0\.1:8222/)
  })
})

describe('HARDEN M4: reader trên NATS thật', { skip: process.env.STREAM_OPTIONAL ? false : 'đặt STREAM_OPTIONAL=1 sau khi bật profile stream' }, () => {
  const URL = process.env.NATS_TEST_URL ?? 'nats://127.0.0.1:4222'
  const compose = ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.optional.yml', '--profile', 'stream']
  const ca = () => run('docker', [...compose, 'exec', '-T', 'nats', 'cat', '/certs/ca.pem'])
  const account = (user, pass, inboxPrefix) => ({ user, pass, ca: ca(), ...(inboxPrefix ? { inboxPrefix } : {}) })
  const READER = () => account('reader', process.env.NATS_READER_PASSWORD ?? 'change-me', '_INBOX_reader')
  const BRIDGE = () => account('bridge', process.env.NATS_BRIDGE_PASSWORD ?? 'change-me')
  const denied = /Permissions|TIMEOUT|NO_RESPONDERS/i

  test('HARDEN-07 reader tạo và đọc được consumer của mình qua hộp thư riêng', { timeout: 30_000 }, async () => {
    const { natsConnect, jetstreamManager } = await import('../services/workflow-bridge/stream.js')
    const nc = await natsConnect(URL, READER())
    const jsm = await jetstreamManager(nc, { checkAPI: false })
    const ci = await jsm.consumers.add('DX', { filter_subject: 'dx.>', ack_policy: 'none', inactive_threshold: 30e9 })
    assert.ok((await jsm.consumers.info('DX', ci.name)).name)
    await nc.close()
  })

  test('HARDEN-08 (nghịch) reader không xóa được consumer của người khác, không gọi được STREAM.MSG.GET', { timeout: 30_000 }, async () => {
    const { natsConnect, jetstreamManager } = await import('../services/workflow-bridge/stream.js')
    const nc = await natsConnect(URL, READER())
    const jsm = await jetstreamManager(nc, { checkAPI: false })
    const ci = await jsm.consumers.add('DX', { filter_subject: 'dx.>', ack_policy: 'none', inactive_threshold: 30e9 })
    await assert.rejects(nc.request(`$JS.API.CONSUMER.DELETE.DX.${ci.name}`, '', { timeout: 3000 }), denied)
    await assert.rejects(nc.request('$JS.API.STREAM.MSG.GET.DX', JSON.stringify({ last_by_subj: 'dx.default.submission.approve' }), { timeout: 3000 }), denied)
    assert.ok((await jsm.consumers.info('DX', ci.name)).name, 'consumer vẫn còn')
    await nc.close()
  })

  test('HARDEN-09 (nghịch) reader không nghe được trả lời gửi cho bridge (_INBOX.>), và không dùng được hộp thư chung', { timeout: 30_000 }, async () => {
    const { natsConnect, jetstreamManager } = await import('../services/workflow-bridge/stream.js')
    const reader = await natsConnect(URL, READER())
    const heard = []
    // Máy chủ từ chối đăng ký thì thư viện gọi callback(lỗi, {}): chỉ đếm tin thật, không đếm lỗi quyền.
    reader.subscribe('_INBOX.>', { callback: (e, m) => !e && heard.push(m) })
    const bridge = await natsConnect(URL, BRIDGE())
    const jsm = await jetstreamManager(bridge, { checkAPI: false })
    await jsm.streams.info('DX') // trả lời đi vào _INBOX.<mã> của bridge
    await new Promise((ok) => setTimeout(ok, 500))
    assert.equal(heard.length, 0, 'reader nghe được trả lời của bridge')
    const shared = await natsConnect(URL, { ...READER(), inboxPrefix: '_INBOX' })
    await assert.rejects((await jetstreamManager(shared, { checkAPI: false })).streams.info('DX'), denied)
    await Promise.all([reader.close(), bridge.close(), shared.close().catch(() => {})])
  })
})

describe('HARDEN L8: migrate.sh chạy mỗi tệp SQL trong một giao dịch', () => {
  const script = readFileSync(join(ROOT, 'scripts/migrate.sh'), 'utf8')
  test('HARDEN-11 migrate.sh dùng psql -1 và ON_ERROR_STOP cho từng tệp', () => {
    assert.match(script, /ON_ERROR_STOP=1/)
    assert.match(script, /psql -1 -f -/)
  })
  test('HARDEN-12 (nghịch) mọi tệp migration 05 trở đi chạy được trong giao dịch: không có lệnh bị cấm trong giao dịch', () => {
    const dir = join(ROOT, 'infra/postgres/init')
    const banned = /\b(CREATE\s+(UNIQUE\s+)?INDEX\s+CONCURRENTLY|DROP\s+INDEX\s+CONCURRENTLY|CREATE\s+DATABASE|DROP\s+DATABASE|ALTER\s+SYSTEM|VACUUM|REINDEX\s+(DATABASE|SYSTEM)|CREATE\s+TABLESPACE|ALTER\s+TYPE\s+\S+\s+ADD\s+VALUE)\b/i
    for (const f of readdirSync(dir).filter((n) => n >= '05' && n.endsWith('.sql'))) {
      const code = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n')
      const hasMarker = /^-- migrate: no-transaction/m.test(readFileSync(join(dir, f), 'utf8').split('\n').slice(0, 5).join('\n'))
      assert.ok(!banned.test(code) || hasMarker, `${f} có lệnh không chạy được trong giao dịch mà thiếu dòng "-- migrate: no-transaction"`)
    }
  })
})

// Ca thật: PostgreSQL cục bộ qua psql (docker giả chuyển "compose exec postgres" sang psql trên máy), CSDL tạm, không đụng CSDL đang dùng.
describe('HARDEN L8: tệp SQL hỏng giữa chừng không để lại thay đổi nửa vời', { skip: process.env.MIGRATE_TEST_PG ? false : 'đặt MIGRATE_TEST_PG=1 và PGHOST, PGPORT, PGUSER trỏ tới một PostgreSQL thử' }, () => {
  let t
  let db
  const psql = (...args) => spawnSync('psql', ['-d', db, '-v', 'ON_ERROR_STOP=1', '-q', '-At', ...args], { encoding: 'utf8' })
  const q = (sqlText) => psql('-c', sqlText).stdout.trim()
  const migrate = (dir) => spawnSync('sh', ['scripts/migrate.sh'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${join(t, 'bin')}:${process.env.PATH}`, MIGRATE_DIR: dir, POSTGRES_USER: process.env.PGUSER ?? 'postgres', POSTGRES_DB: db } })
  const files = (dir, map) => { mkdirSync(dir, { recursive: true }); for (const [n, c] of Object.entries(map)) writeFileSync(join(dir, n), c) }
  const base = { '05-ok.sql': 'CREATE TABLE IF NOT EXISTS mig_ok (id int);\nINSERT INTO mig_ok VALUES (1);\n' }

  test('HARDEN-13 (nghịch) tệp hỏng ở lệnh thứ ba: hai lệnh đầu của chính tệp đó bị hoàn tác, tệp trước đó vẫn giữ, dừng ở tệp hỏng', () => {
    t = mkdtempSync(join(tmpdir(), 'migrate-'))
    db = `mig_${Date.now().toString(36)}`
    mkdirSync(join(t, 'bin'))
    // "docker compose up -d --wait ..." thành công; "docker compose exec -T [-e BIẾN=giá trị] postgres sh -c <lệnh> sh <đối số>" chạy lệnh ngay trên máy này.
    writeFileSync(join(t, 'bin', 'docker'), '#!/bin/sh\ncase "$*" in *"up -d --wait"*) exit 0 ;; esac\nshift 3\nif [ "$1" = -e ]; then export "$2"; shift 2; fi\nshift\nexec "$@"\n')
    chmodSync(join(t, 'bin', 'docker'), 0o755)
    assert.equal(spawnSync('psql', ['-d', 'postgres', '-c', `CREATE DATABASE ${db}`], { encoding: 'utf8' }).status, 0)
    try {
      q('CREATE TABLE submission_event (id int)')
      const dir = join(t, 'sql')
      files(dir, { ...base, '06-hong.sql': 'CREATE TABLE mig_nua_voi (id int);\nINSERT INTO mig_nua_voi VALUES (1);\nINSERT INTO bang_khong_co VALUES (1);\nCREATE TABLE mig_sau_loi (id int);\n', '07-sau.sql': 'CREATE TABLE mig_07 (id int);\n' })
      const r = migrate(dir)
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.match(r.stderr, /Lỗi khi áp 06-hong\.sql/)
      assert.equal(q("SELECT to_regclass('mig_ok') IS NOT NULL"), 't', 'tệp 05 đã áp xong phải còn')
      assert.equal(q("SELECT to_regclass('mig_nua_voi') IS NULL AND to_regclass('mig_sau_loi') IS NULL"), 't', 'thay đổi nửa vời của tệp hỏng phải bị hoàn tác')
      assert.equal(q("SELECT to_regclass('mig_07') IS NULL"), 't', 'tệp sau tệp hỏng chưa được áp')
    } catch (err) { rmSync(t, { recursive: true, force: true }); throw err }
  })

  test('HARDEN-14 tệp đã sửa thì áp lại đầy đủ; tệp có dòng no-transaction chạy ngoài giao dịch (CREATE INDEX CONCURRENTLY)', () => {
    try {
      const dir = join(t, 'sql2')
      files(dir, { ...base, '06-sua.sql': 'CREATE TABLE IF NOT EXISTS mig_nua_voi (id int);\n', '07-chi-muc.sql': '-- migrate: no-transaction (CREATE INDEX CONCURRENTLY không chạy được trong giao dịch)\nCREATE INDEX CONCURRENTLY IF NOT EXISTS mig_ok_idx ON mig_ok (id);\n' })
      const r = migrate(dir)
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(q("SELECT to_regclass('mig_nua_voi') IS NOT NULL AND to_regclass('mig_ok_idx') IS NOT NULL"), 't')
      // Không có dòng đánh dấu thì CREATE INDEX CONCURRENTLY phải bị từ chối (chứng minh -1 đang có hiệu lực).
      const dir2 = join(t, 'sql3')
      files(dir2, { '05-khong-danh-dau.sql': 'CREATE INDEX CONCURRENTLY IF NOT EXISTS mig_ok_idx2 ON mig_ok (id);\n' })
      const bad = migrate(dir2)
      assert.equal(bad.status, 1)
      assert.match(bad.stderr, /cannot run inside a transaction block/)
    } finally {
      spawnSync('psql', ['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${db} WITH (FORCE)`], { encoding: 'utf8' })
      rmSync(t, { recursive: true, force: true })
    }
  })
})
