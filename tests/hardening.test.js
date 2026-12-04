// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cứng hóa vận hành (nhật ký, NATS, migration). Ca tĩnh luôn chạy; ca cần hệ thống thật có điều kiện bật ghi ở từng ca.
//   M3: Vector không gắn docker.sock, proxy ổ cắm Docker chỉ cho đọc (HARDEN_LOGS=1 sau khi bật profile logs để thử 403 thật)
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { run } from './lib.js'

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
    const get = code(`printf 'GET /containers/json HTTP/1.0\\r\\n\\r\\n' | nc docker-socket-proxy 2375 | head -1`)
    assert.match(get, /200/)
  })
})
