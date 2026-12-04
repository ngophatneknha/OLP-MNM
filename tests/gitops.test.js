// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Z-10: bộ điều khiển GitOps (scripts/gitops.sh) trên kho Git thật, Docker được thay bằng tệp ghi lại lệnh để không đụng hệ thống
// đang chạy. Mã ca: GITOPS-xx. Lệnh kiểm sức khỏe giả: bản có tệp HONG coi là không khỏe.
import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from 'node:fs'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT } from './lib.js'

const FILES = ['scripts/gitops.sh', 'scripts/migrate.sh', 'docker-compose.yml', 'docker-compose.optional.yml', 'infra/hasura/metadata.json', 'infra/apisix/apisix.yaml']
let dir
let bin
let log
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=kiem-thu', '-c', 'user.email=kiem-thu@example.invalid', ...args], { cwd, encoding: 'utf8' }).trim()
const env = (extra = {}) => ({ ...process.env, PATH: `${bin}:${process.env.PATH}`, GITOPS_HEALTH: 'test ! -f HONG', GITOPS_ROOT: '', DOCKER_LOG: log, ...extra })
const gitops = (host, cmd, extra) => spawnSync('sh', ['scripts/gitops.sh', cmd], { cwd: host, env: env(extra), encoding: 'utf8' })
const head = (host) => git(host, 'rev-parse', 'HEAD')
/** Đẩy một commit lên kho gốc từ bản làm việc của "nhà phát triển". */
function push(change, msg) {
  change(join(dir, 'dev'))
  git(join(dir, 'dev'), 'add', '-A')
  git(join(dir, 'dev'), 'commit', '-q', '-m', msg)
  git(join(dir, 'dev'), 'push', '-q', 'origin', 'main')
  return head(join(dir, 'dev'))
}
const docker = () => (existsSync(log) ? readFileSync(log, 'utf8') : '')

describe('GITOPS: bộ điều khiển GitOps (Z-10)', () => {
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'gitops-'))
    bin = join(dir, 'bin')
    log = join(dir, 'docker.log')
    mkdirSync(bin)
    // Docker giả: ghi lệnh; "config --format json" trả cấu hình rỗng.
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\necho "$*" >> "$DOCKER_LOG"\ncase "$*" in *"--format json"*) echo \'{"services":{}}\' ;; esac\nexit 0\n')
    // ssh giả: chạy lệnh trên chính máy này (đủ để kiểm thứ tự rollout).
    writeFileSync(join(bin, 'ssh-gia'), '#!/bin/sh\nshift\nsh -c "$*"\n')
    for (const f of ['docker', 'ssh-gia']) chmodSync(join(bin, f), 0o755)
    const dev = join(dir, 'dev')
    mkdirSync(dev)
    git(dev, 'init', '-q', '-b', 'main')
    for (const f of FILES) cpSync(join(ROOT, f), join(dev, f), { recursive: true })
    git(dev, 'add', '-A')
    git(dev, 'commit', '-q', '-m', 'bản đầu')
    git(dir, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
    git(dev, 'remote', 'add', 'origin', join(dir, 'origin.git'))
    git(dev, 'push', '-q', 'origin', 'main')
    for (const h of ['may1', 'may2']) git(dir, 'clone', '-q', join(dir, 'origin.git'), h)
  })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test('GITOPS-01 lần đầu: triển khai bản trên nhánh, kiểm sức khỏe, ghi bản tốt; không có bản mới thì chỉ sửa lệch, không dựng lại', () => {
    const m1 = join(dir, 'may1')
    const r = gitops(m1, 'apply')
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.match(r.stdout, /Đã triển khai .* khỏe/)
    assert.match(docker(), /compose up -d --build/)
    assert.equal(readFileSync(join(m1, '.git/gitops-applied'), 'utf8').trim(), head(m1))
    writeFileSync(log, '')
    const again = gitops(m1, 'apply')
    assert.equal(again.status, 0)
    assert.match(again.stdout, /khớp với kho/)
    assert.doesNotMatch(docker(), /--build/, 'không có bản mới thì không dựng lại')
    assert.match(docker(), /compose up -d\n/, 'vẫn đưa dịch vụ bị dừng hay bị đổi tay về như kho')
  })

  test('GITOPS-02 bản mới không khỏe: tự hoàn tác về bản tốt, chặn bản hỏng (vòng sau không thử lại); có bản sửa thì triển khai', () => {
    const m1 = join(dir, 'may1')
    const good = head(m1)
    const bad = push((d) => writeFileSync(join(d, 'HONG'), 'x'), 'bản hỏng')
    const r = gitops(m1, 'apply')
    assert.notEqual(r.status, 0)
    assert.equal(head(m1), good, 'thư mục chạy phải về bản tốt')
    assert.ok(!existsSync(join(m1, 'HONG')))
    assert.equal(readFileSync(join(m1, '.git/gitops-bad'), 'utf8').trim(), bad)
    assert.match(readFileSync(join(m1, '.git/gitops-status'), 'utf8'), /rolled-back/)
    assert.equal((docker().match(/up -d --build/g) ?? []).length >= 2, true, 'triển khai bản hỏng rồi triển khai lại bản tốt')
    writeFileSync(log, '')
    const blocked = gitops(m1, 'apply')
    assert.notEqual(blocked.status, 0)
    assert.match(blocked.stdout, /đã hỏng lần trước/)
    assert.doesNotMatch(docker(), /--build/)
    const fixed = push((d) => rmSync(join(d, 'HONG')), 'sửa bản hỏng')
    assert.equal(gitops(m1, 'apply').status, 0)
    assert.equal(head(m1), fixed)
    assert.ok(!existsSync(join(m1, '.git/gitops-bad')))
    assert.match(gitops(m1, 'status').stdout, new RegExp(`Bản tốt đang chạy: ${fixed}`))
  })

  test('GITOPS-03 cấu hình hỏng (tuyến cổng API mất dấu #END) bị chặn trước khi triển khai', () => {
    const m1 = join(dir, 'may1')
    const good = head(m1)
    push((d) => writeFileSync(join(d, 'infra/apisix/apisix.yaml'), readFileSync(join(d, 'infra/apisix/apisix.yaml'), 'utf8').replaceAll('#END', '')), 'cấu hình hỏng')
    writeFileSync(log, '')
    const r = gitops(m1, 'apply')
    assert.notEqual(r.status, 0)
    assert.equal(head(m1), good)
    assert.doesNotMatch(docker(), /--build/, 'không dựng gì khi cấu hình không hợp lệ')
    push((d) => writeFileSync(join(d, 'infra/apisix/apisix.yaml'), readFileSync(join(ROOT, 'infra/apisix/apisix.yaml'), 'utf8')), 'sửa cấu hình')
    assert.equal(gitops(m1, 'apply').status, 0)
  })

  test('GITOPS-04 rollout nhiều máy: lần lượt từng máy; máy đầu hỏng thì dừng, máy sau giữ nguyên bản cũ', () => {
    const [m1, m2] = [join(dir, 'may1'), join(dir, 'may2')]
    const hosts = `local kiem-thu@may2:${m2}`
    const ok = gitops(m1, 'rollout', { GITOPS_HOSTS: hosts, GITOPS_SSH: join(bin, 'ssh-gia') })
    assert.equal(ok.status, 0, ok.stderr + ok.stdout)
    assert.match(ok.stdout, /Rollout xong trên 2 máy/, ok.stdout)
    assert.equal(head(m2), head(m1))
    const before2 = head(m2)
    push((d) => writeFileSync(join(d, 'HONG'), 'x'), 'bản hỏng 2')
    const r = gitops(m1, 'rollout', { GITOPS_HOSTS: hosts, GITOPS_SSH: join(bin, 'ssh-gia') })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /Dừng rollout: máy local hỏng/)
    assert.equal(head(m2), before2, 'máy 2 không bị đụng tới')
    assert.ok(!existsSync(join(m2, '.git/gitops-bad')))
    assert.notEqual(gitops(m1, 'bogus').status, 0)
  })
})

// M8: chỉ triển khai commit có chữ ký SSH của khóa trong GITOPS_ALLOWED_SIGNERS. Dùng ssh-keygen thật để ký và kiểm.
const sshKeygen = spawnSync('ssh-keygen', ['-?'], { encoding: 'utf8' }).error ? 'cần ssh-keygen (gói openssh-client)' : false
describe('GITOPS-SIGN: kiểm chữ ký commit trước khi triển khai (M8)', { skip: sshKeygen }, () => {
  let t // thư mục tạm của cả bộ ca
  let tbin
  let tlog
  let signers
  const key = (n) => join(t, `khoa-${n}`)
  // Không đọc cấu hình git của máy chạy kiểm thử (có máy đặt sẵn chương trình ký riêng): ký và kiểm bằng ssh-keygen thật.
  const hermetic = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=kiem-thu', '-c', 'user.email=kiem-thu@example.invalid', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...hermetic } }).trim()
  const run = (host, extra = {}) => spawnSync('sh', ['scripts/gitops.sh', 'apply'], { cwd: host, encoding: 'utf8', env: { ...process.env, ...hermetic, PATH: `${tbin}:${process.env.PATH}`, GITOPS_HEALTH: 'true', GITOPS_ROOT: '', DOCKER_LOG: tlog, ...extra } })
  const builds = () => (existsSync(tlog) ? readFileSync(tlog, 'utf8') : '').split('\n').filter((l) => /up -d --build/.test(l)).length
  /** Đẩy một commit từ "nhà phát triển"; signWith là tên khóa (1, 2) hoặc null nếu không ký. */
  function commit(file, signWith) {
    const dev = join(t, 'dev')
    writeFileSync(join(dev, file), file)
    g(dev, 'add', '-A')
    const sign = signWith ? ['-c', 'gpg.format=ssh', '-c', `user.signingkey=${key(signWith)}`, 'commit', '-q', '-S'] : ['commit', '-q']
    g(dev, ...sign, '-m', file)
    g(dev, 'push', '-q', 'origin', 'main')
    return g(dev, 'rev-parse', 'HEAD')
  }
  before(() => {
    t = mkdtempSync(join(tmpdir(), 'gitops-sign-'))
    tbin = join(t, 'bin')
    tlog = join(t, 'docker.log')
    mkdirSync(tbin)
    writeFileSync(join(tbin, 'docker'), '#!/bin/sh\necho "$*" >> "$DOCKER_LOG"\ncase "$*" in *"--format json"*) echo \'{"services":{}}\' ;; esac\nexit 0\n')
    chmodSync(join(tbin, 'docker'), 0o755)
    for (const n of [1, 2]) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `khoa${n}`, '-f', key(n)])
    // Chỉ khóa 1 có trong danh sách người ký tin cậy; khóa 2 là khóa lạ.
    signers = join(t, 'allowed_signers')
    writeFileSync(signers, `kiem-thu@example.invalid namespaces="git" ${readFileSync(`${key(1)}.pub`, 'utf8').trim()}\n`)
    const dev = join(t, 'dev')
    mkdirSync(dev)
    g(dev, 'init', '-q', '-b', 'main')
    for (const f of FILES) cpSync(join(ROOT, f), join(dev, f), { recursive: true })
    g(dev, 'add', '-A')
    g(dev, 'commit', '-q', '-m', 'bản đầu')
    g(t, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
    g(dev, 'remote', 'add', 'origin', join(t, 'origin.git'))
    g(dev, 'push', '-q', 'origin', 'main')
    g(t, 'clone', '-q', join(t, 'origin.git'), 'may')
  })
  after(() => rmSync(t, { recursive: true, force: true }))

  test('SIGN-01 không đặt GITOPS_ALLOWED_SIGNERS: vẫn triển khai commit chưa ký (không làm gãy đội), nhưng cảnh báo mỗi vòng', () => {
    const may = join(t, 'may')
    const r = run(may)
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.match(r.stderr, /CẢNH BÁO.*GITOPS_ALLOWED_SIGNERS.*KHÔNG kiểm chữ ký/)
    const again = run(may)
    assert.match(again.stderr, /CẢNH BÁO/, 'cảnh báo mỗi lần chạy')
  })

  test('SIGN-02 (nghịch) đặt GITOPS_ALLOWED_SIGNERS: commit không ký bị từ chối, không dựng gì, giữ bản cũ', () => {
    const may = join(t, 'may')
    const good = g(may, 'rev-parse', 'HEAD')
    commit('chua-ky', null)
    const before = builds()
    const r = run(may, { GITOPS_ALLOWED_SIGNERS: signers })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /chưa ký hoặc ký bằng khóa ngoài danh sách/)
    assert.equal(builds(), before, 'không triển khai bản chưa ký')
    assert.equal(g(may, 'rev-parse', 'HEAD'), good)
    assert.match(readFileSync(join(may, '.git/gitops-status'), 'utf8'), /rejected/)
    assert.ok(!existsSync(join(may, 'chua-ky')))
  })

  test('SIGN-03 (nghịch) commit ký bằng khóa ngoài danh sách bị từ chối', () => {
    const may = join(t, 'may')
    commit('khoa-la', 2)
    const before = builds()
    const r = run(may, { GITOPS_ALLOWED_SIGNERS: signers })
    assert.notEqual(r.status, 0)
    assert.equal(builds(), before)
    assert.ok(!existsSync(join(may, 'khoa-la')))
  })

  test('SIGN-04 commit ký bằng khóa trong danh sách thì được triển khai; đường dẫn tương đối với thư mục kho cũng dùng được', () => {
    const may = join(t, 'may')
    const head = commit('da-ky', 1)
    const r = run(may, { GITOPS_ALLOWED_SIGNERS: signers })
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.match(r.stdout, /Chữ ký của .* hợp lệ/)
    assert.equal(g(may, 'rev-parse', 'HEAD'), head)
    assert.equal(readFileSync(join(may, '.git/gitops-applied'), 'utf8').trim(), head)
    const head2 = commit('da-ky-2', 1)
    writeFileSync(join(may, '..', 'allowed_signers.sao'), readFileSync(signers))
    execFileSync('cp', [signers, join(may, 'signers.txt')])
    const rel = run(may, { GITOPS_ALLOWED_SIGNERS: 'signers.txt' })
    assert.equal(rel.status, 0, rel.stderr + rel.stdout)
    assert.equal(g(may, 'rev-parse', 'HEAD'), head2)
  })

  test('SIGN-05 (nghịch) tệp allowed_signers không đọc được thì không triển khai', () => {
    const may = join(t, 'may')
    commit('sau-do', 1)
    const before = builds()
    const r = run(may, { GITOPS_ALLOWED_SIGNERS: join(t, 'khong-co-tep') })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /Không đọc được tệp GITOPS_ALLOWED_SIGNERS/)
    assert.equal(builds(), before)
  })

  test('SIGN-06 (nghịch) GITOPS_ALLOWED_SIGNERS đặt trong .env của kho cũng có hiệu lực', () => {
    const may = join(t, 'may')
    writeFileSync(join(may, '.env'), `GITOPS_ALLOWED_SIGNERS="${signers}"\n`)
    commit('env-chua-ky', null)
    const before = builds()
    const r = run(may)
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /chưa ký hoặc ký bằng khóa ngoài danh sách/)
    assert.doesNotMatch(r.stderr, /CẢNH BÁO/)
    assert.equal(builds(), before)
    commit('env-da-ky', 1)
    assert.equal(run(may).status, 0)
  })
})

// M8: khóa bằng flock. Bản mới có lệnh kiểm sức khỏe chậm (GITOPS_HEALTH='sleep ...') để giữ vòng hòa giải đang chạy.
const hasFlock = spawnSync('flock', ['--version'], { encoding: 'utf8' }).error ? 'cần flock (gói util-linux)' : false
describe('GITOPS-LOCK: một vòng tại một thời điểm, khóa tự nhả khi tiến trình bị giết (M8)', { skip: hasFlock }, () => {
  let t
  let tbin
  let tlog
  const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=kiem-thu', '-c', 'user.email=kiem-thu@example.invalid', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim()
  const envOf = (extra) => ({ ...process.env, PATH: `${tbin}:${process.env.PATH}`, GITOPS_HEALTH: 'true', GITOPS_ROOT: '', DOCKER_LOG: tlog, ...extra })
  const apply = (extra = {}) => spawnSync('sh', ['scripts/gitops.sh', 'apply'], { cwd: join(t, 'may'), encoding: 'utf8', env: envOf(extra) })
  const publish = (name) => {
    writeFileSync(join(t, 'dev', name), name)
    g(join(t, 'dev'), 'add', '-A')
    g(join(t, 'dev'), 'commit', '-q', '-m', name)
    g(join(t, 'dev'), 'push', '-q', 'origin', 'main')
  }
  const waitFor = async (cond, what) => {
    for (let i = 0; i < 100; i++) { if (cond()) return; await new Promise((ok) => setTimeout(ok, 100)) }
    assert.fail(`quá hạn chờ: ${what}`)
  }
  /** Chạy apply với bản mới và lệnh kiểm sức khỏe treo; trả về tiến trình khi đã vào bước kiểm sức khỏe (đang giữ khóa). */
  async function holding(name) {
    publish(name)
    writeFileSync(tlog, '')
    const child = spawn('sh', ['scripts/gitops.sh', 'apply'], { cwd: join(t, 'may'), env: envOf({ GITOPS_HEALTH: 'echo ĐANG-KIỂM; sleep 60' }), detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    await waitFor(() => out.includes('ĐANG-KIỂM'), 'vòng đầu vào bước kiểm sức khỏe')
    return child
  }
  const reap = (child) => { try { process.kill(-child.pid, 'SIGKILL') } catch { /* đã chết */ } }

  before(() => {
    t = mkdtempSync(join(tmpdir(), 'gitops-lock-'))
    tbin = join(t, 'bin')
    tlog = join(t, 'docker.log')
    mkdirSync(tbin)
    writeFileSync(join(tbin, 'docker'), '#!/bin/sh\necho "$*" >> "$DOCKER_LOG"\ncase "$*" in *"--format json"*) echo \'{"services":{}}\' ;; esac\nexit 0\n')
    chmodSync(join(tbin, 'docker'), 0o755)
    const dev = join(t, 'dev')
    mkdirSync(dev)
    g(dev, 'init', '-q', '-b', 'main')
    for (const f of FILES) cpSync(join(ROOT, f), join(dev, f), { recursive: true })
    g(dev, 'add', '-A')
    g(dev, 'commit', '-q', '-m', 'bản đầu')
    g(t, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
    g(dev, 'remote', 'add', 'origin', join(t, 'origin.git'))
    g(dev, 'push', '-q', 'origin', 'main')
    g(t, 'clone', '-q', join(t, 'origin.git'), 'may')
    assert.equal(apply().status, 0) // bản đầu
  })
  after(() => rmSync(t, { recursive: true, force: true }))

  test('LOCK-01 (nghịch) hai vòng đồng thời: vòng sau thoát ngay, không chạy chồng, không dựng lần hai', async () => {
    const first = await holding('lock-1')
    try {
      const builds = () => readFileSync(tlog, 'utf8').split('\n').filter((l) => /up -d --build/.test(l)).length
      const before = builds()
      const second = apply()
      assert.notEqual(second.status, 0)
      assert.match(second.stderr, /Đang có một vòng hòa giải khác chạy/)
      assert.equal(builds(), before, 'vòng sau không được triển khai chồng')
    } finally {
      reap(first)
    }
  })

  test('LOCK-02 khóa tự nhả khi tiến trình bị kill -9 (kể cả khi lệnh con còn sống): vòng sau chạy được, không kẹt', async () => {
    const first = await holding('lock-2')
    process.kill(first.pid, 'SIGKILL') // chỉ giết tiến trình gitops; lệnh kiểm sức khỏe (sleep) còn sống
    try {
      await new Promise((ok) => first.on('exit', ok))
      const next = apply()
      assert.doesNotMatch(next.stderr, /Đang có một vòng/, 'khóa bị kẹt sau khi tiến trình chết')
      assert.equal(next.status, 0, next.stderr + next.stdout)
    } finally {
      reap(first)
    }
  })

  test('LOCK-03 hai lần chạy lần lượt đều chạy bình thường (khóa được nhả khi vòng kết thúc)', () => {
    assert.equal(apply().status, 0)
    assert.equal(apply().status, 0)
  })
})

// L1: tệp unit systemd sinh theo thư mục kho và người dùng hiện tại, mẫu trong kho không còn đường dẫn tuyệt đối.
describe('GITOPS-UNIT: install-unit (L1)', () => {
  let t
  const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=kiem-thu', '-c', 'user.email=kiem-thu@example.invalid', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim()
  const repo = (name) => {
    const d = join(t, name)
    mkdirSync(d, { recursive: true })
    for (const f of ['scripts/gitops.sh', 'infra/gitops/dxlab-gitops.service']) cpSync(join(ROOT, f), join(d, f), { recursive: true })
    g(d, 'init', '-q', '-b', 'main')
    return d
  }
  const install = (cwd, ...args) => spawnSync('sh', ['scripts/gitops.sh', 'install-unit', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GITOPS_ROOT: '', SUDO_USER: '' } })
  before(() => { t = mkdtempSync(join(tmpdir(), 'gitops-unit-')) })
  after(() => rmSync(t, { recursive: true, force: true }))

  test('UNIT-01 mẫu trong kho không còn đường dẫn tuyệt đối hay người dùng cố định', () => {
    const tpl = readFileSync(join(ROOT, 'infra/gitops/dxlab-gitops.service'), 'utf8')
    assert.doesNotMatch(tpl, /^WorkingDirectory=\//m)
    assert.doesNotMatch(tpl, /\/srv\/olp-mnm|^User=dxlab/m)
    for (const p of ['@KHO@', '@NGUOI@', '@NHANH@']) assert.ok(tpl.includes(p), p)
  })

  test('UNIT-02 sinh tệp unit theo thư mục kho hiện tại và người dùng hiện tại, không còn chỗ giữ chỗ', () => {
    const d = repo('kho-a')
    const out = join(t, 'a.service')
    const r = install(d, out)
    assert.equal(r.status, 0, r.stderr)
    const unit = readFileSync(out, 'utf8')
    assert.match(unit, new RegExp(`^WorkingDirectory=${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
    assert.match(unit, new RegExp(`^User=${execFileSync('id', ['-un'], { encoding: 'utf8' }).trim()}$`, 'm'))
    assert.match(unit, /^Environment=GITOPS_BRANCH=main$/m)
    assert.doesNotMatch(unit, /@(KHO|NGUOI|NHANH)@/)
    assert.equal(install(d).stdout.includes(`WorkingDirectory=${d}`), true, 'không chỉ tệp thì in ra màn hình')
  })

  test('UNIT-03 hai kho ở hai nơi cho hai tệp unit khác nhau; GITOPS_BRANCH được tôn trọng', () => {
    const [x, y] = [repo('kho-x'), repo('kho-y')]
    const a = install(x).stdout
    const b = spawnSync('sh', ['scripts/gitops.sh', 'install-unit'], { cwd: y, encoding: 'utf8', env: { ...process.env, GITOPS_ROOT: '', SUDO_USER: '', GITOPS_BRANCH: 'release/2.6.0' } }).stdout
    assert.notEqual(a, b)
    assert.match(b, /^WorkingDirectory=.*kho-y$/m)
    assert.match(b, /^Environment=GITOPS_BRANCH=release\/2\.6\.0$/m)
  })

  test('UNIT-04 (nghịch) thư mục kho có khoảng trắng hay % thì từ chối, không ghi tệp hỏng', () => {
    const d = repo('kho có khoảng trắng')
    const out = join(t, 'hong.service')
    const r = install(d, out)
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /không an toàn cho systemd/)
    assert.ok(!existsSync(out))
    assert.notEqual(spawnSync('sh', ['scripts/gitops.sh', 'install-unit'], { cwd: repo('kho-nhanh'), encoding: 'utf8', env: { ...process.env, GITOPS_ROOT: '', GITOPS_BRANCH: 'x;rm -rf /' } }).status, 0, 'tên nhánh lạ bị từ chối')
  })
})
