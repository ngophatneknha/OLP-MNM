// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { handleEvents, notify, clientCount } from './events.js'

test('SSE: kết nối nhận được nhịp khi notify, và được dọn khi đóng', async (t) => {
  const srv = createServer(handleEvents).listen(0)
  // Đóng máy chủ cả khi một khẳng định hỏng: máy chủ còn mở thì tiến trình kiểm thử không thoát, cả bộ kiểm thử treo thay vì báo lỗi.
  t.after(() => { srv.closeAllConnections(); srv.close() })
  const ctl = new AbortController()
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/events`, { signal: ctl.signal })
  assert.equal(res.headers.get('content-type'), 'text/event-stream')
  assert.equal(res.headers.get('x-accel-buffering'), 'no')
  const reader = res.body.getReader()
  let text = ''
  const read = async (until) => { while (!text.includes(until)) text += new TextDecoder().decode((await reader.read()).value) }
  await read('retry: 3000')
  assert.equal(clientCount(), 1)
  notify()
  await read('data: tick')
  ctl.abort()
  // Máy chủ chỉ biết kết nối đã đóng ở một vòng I/O sau, lâu hơn khi máy bận: chờ tới khi danh sách rỗng (tối đa 5 giây), không chờ cố định.
  for (let i = 0; i < 100 && clientCount() > 0; i++) await new Promise((ok) => setTimeout(ok, 50))
  assert.equal(clientCount(), 0)
})
