// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Z-10: bộ điều khiển GitOps (scripts/gitops.sh) trên kho Git thật, Docker được thay bằng tệp ghi lại lệnh để không đụng hệ thống
// đang chạy. Mã ca: GITOPS-xx. Lệnh kiểm sức khỏe giả: bản có tệp HONG coi là không khỏe.
import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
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
