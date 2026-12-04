// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { live, tick, setConnected, startSocket } from './live.js'

test('nhịp từ máy chủ tải lại ngay; mất kênh thì hỏi mỗi 3 giây; có kênh thì chỉ hỏi bù mỗi 30 giây', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'] })
  let n = 0
  const stop = live(() => { n++ })
  setConnected(false)
  mock.timers.tick(3100)
  await Promise.resolve()
  assert.ok(n >= 1, 'đứt kênh phải hỏi định kỳ')
  const before = n
  setConnected(true)
  mock.timers.tick(10000)
  await Promise.resolve()
  assert.equal(n, before, 'có kênh thì không hỏi dày')
  tick()
  await Promise.resolve()
  assert.equal(n, before + 1, 'nhịp phải tải lại ngay')
  mock.timers.tick(31000)
  await Promise.resolve()
  assert.ok(n >= before + 2, 'vẫn hỏi bù sau 30 giây')
  stop()
  const after = n
  tick(); mock.timers.tick(5000)
  await Promise.resolve()
  assert.equal(n, after, 'hủy đăng ký rồi thì không chạy nữa')
  mock.timers.reset()
})

test('WebSocket: gửi token làm tin đầu, "tick" tải lại màn hình; chưa lần nào xác thực được thì chuyển sang SSE', async () => {
  const made = []
  class FakeSocket {
    constructor(url) { this.url = url; this.sent = []; made.push(this); queueMicrotask(() => this.onopen?.()) }
    send(m) { this.sent.push(m) }
    close() { this.onclose?.() }
  }
  let n = 0
  const stopLive = live(() => { n++ })
  const stop = startSocket('ws://x/ws', async () => 'tok', () => assert.fail('đang chạy tốt, không được chuyển SSE'), FakeSocket)
  await new Promise((ok) => setTimeout(ok, 0))
  assert.deepEqual(made[0].sent, ['{"token":"tok"}'])
  made[0].onmessage({ data: 'ready' })
  const before = n
  made[0].onmessage({ data: 'tick' })
  await new Promise((ok) => setTimeout(ok, 0))
  assert.ok(n > before, 'nhịp phải tải lại')
  stop()
  stopLive()

  mock.timers.enable({ apis: ['setTimeout'] })
  let fellBack = 0
  const broken = []
  class Refused { constructor() { broken.push(this); queueMicrotask(() => this.onclose()) } }
  startSocket('ws://x/ws', async () => 'tok', () => { fellBack++ }, Refused)
  await Promise.resolve(); await Promise.resolve()
  mock.timers.tick(3000)
  await Promise.resolve(); await Promise.resolve()
  assert.equal(broken.length, 2)
  assert.equal(fellBack, 1, 'hai lần không xác thực được thì dùng SSE')
  mock.timers.reset()
})
