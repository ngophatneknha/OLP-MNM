// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

// Máy nhận OTLP giả (thay Jaeger) và một dịch vụ phía sau giả (thay Hasura/Flowable): ghi lại những gì nhận được.
const received = []
const downstream = []
const collector = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => { received.push({ path: req.url, type: req.headers['content-type'], body: JSON.parse(body) }); res.end('{}') })
})
const backend = createServer((req, res) => { downstream.push(req.headers.traceparent); res.writeHead(req.url === '/hong' ? 503 : 200).end('ok') })
await new Promise((r) => collector.listen(0, '127.0.0.1', r))
await new Promise((r) => backend.listen(0, '127.0.0.1', r))
after(() => { collector.close(); backend.close() })
process.env.OTEL_EXPORTER_OTLP_ENDPOINT = `http://127.0.0.1:${collector.address().port}`
const BACK = `http://127.0.0.1:${backend.address().port}`
const { traceIdOf, traceIdOfHeader, withSpan, serveTraced, current, flush } = await import('./trace.js')
const { adminHeaders } = await import('./db.js')

const allSpans = () => received.flatMap((r) => r.body.resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans)))
const attrOf = (span, key) => span.attributes.find((a) => a.key === key)?.value
function fakeReqRes(headers = {}, url = '/ngsi-ld/v1/entities?q=0912345678') {
  const listeners = {}
  const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v }, getHeader(k) { return this.headers[k] }, on(ev, fn) { listeners[ev] = fn }, finish() { listeners.finish?.() } }
  return { req: { method: 'GET', url, headers }, res }
}

test('traceparent đúng chuẩn W3C được đọc; sai dạng, toàn số 0 hay phiên bản lạ bị bỏ qua', () => {
  assert.equal(traceIdOfHeader('00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01'), '0af7651916cd43dd8448eb211c80319c')
  for (const bad of [undefined, '', 'abc', '00-00000000000000000000000000000000-b7ad6b7169203331-01', '00-0af7651916cd43dd8448eb211c80319c-0000000000000000-01',
    'ff-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01', '00-0AF7651916CD43DD8448EB211C80319C-b7ad6b7169203331-01', `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01\r\nX: y`]) {
    assert.equal(traceIdOfHeader(bad), undefined, String(bad))
  }
})

test('yêu cầu đi qua cổng: span của bridge nối tiếp chuỗi truy vết của cổng, fetch ra ngoài mang traceparent con, span được gửi OTLP/JSON', async () => {
  const gateway = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
  const { req, res } = fakeReqRes({ traceparent: gateway })
  let inner
  await serveTraced(req, res, async () => {
    inner = current().span.spanContext()
    await fetch(`${BACK}/ok`)
    await fetch(`${BACK}/hong`)
  })
  res.finish()
  await flush()
  assert.equal(inner.traceId, '4bf92f3577b34da6a3ce929d0e0e4736')
  assert.equal(res.headers.traceparent, `00-${inner.traceId}-${inner.spanId}-01`, 'phản hồi trả lại traceparent để bên gọi tìm được chuỗi')
  assert.equal(downstream.length, 2)
  for (const h of downstream) {
    assert.equal(traceIdOfHeader(h), inner.traceId, 'dịch vụ phía sau nhận cùng mã truy vết')
    assert.notEqual(h.split('-')[2], inner.spanId, 'nhưng là span con')
  }
  assert.equal(received.at(-1).path, '/v1/traces')
  assert.equal(received.at(-1).type, 'application/json')
  const spans = allSpans().filter((s) => s.traceId === inner.traceId)
  const server = spans.find((s) => s.kind === 2)
  assert.equal(server.parentSpanId, '00f067aa0ba902b7', 'span gốc của bridge là con của span ở cổng')
  const clients = spans.filter((s) => s.kind === 3)
  assert.equal(clients.length, 2)
  assert.ok(clients.every((c) => c.parentSpanId === server.spanId))
  assert.equal(clients.find((c) => attrOf(c, 'url.path').stringValue === '/hong').status.code, 2, 'lỗi 503 phía sau đánh dấu span lỗi')
  assert.ok(BigInt(server.endTimeUnixNano) >= BigInt(server.startTimeUnixNano))
  assert.equal(received.at(-1).body.resourceSpans[0].resource.attributes.find((a) => a.key === 'service.name').value.stringValue, 'workflow-bridge')
  const text = JSON.stringify(spans)
  assert.doesNotMatch(text, /0912345678/, 'chuỗi truy vấn (có thể chứa PII) không vào span')
  assert.doesNotMatch(text, /authorization|Bearer/i)
})

test('cổng không lấy mẫu (cờ 00) thì bridge không gửi span nhưng vẫn mang cùng mã truy vết xuống dưới', async () => {
  const before = allSpans().length
  const { req, res } = fakeReqRes({ traceparent: '00-11111111111111111111111111111111-2222222222222222-00' })
  await serveTraced(req, res, () => fetch(`${BACK}/ok`))
  res.finish()
  await flush()
  assert.equal(allSpans().length, before)
  assert.match(downstream.at(-1), /^00-11111111111111111111111111111111-[0-9a-f]{16}-00$/)
})

test('gọi thẳng không qua cổng thì mở chuỗi mới; kiểm tra sức khỏe và việc nền không tạo span', async () => {
  const { req, res } = fakeReqRes({})
  let traceId
  await serveTraced(req, res, () => { traceId = traceIdOf(current().span) })
  res.finish()
  await flush()
  assert.match(traceId, /^[0-9a-f]{32}$/)
  assert.ok(!allSpans().find((s) => s.traceId === traceId).parentSpanId, 'span gốc, không có cha')
  const health = fakeReqRes({}, '/')
  let ctx = 'chưa chạy'
  await serveTraced({ ...health.req, method: 'GET' }, health.res, () => { ctx = current() })
  assert.equal(ctx, undefined)
  assert.equal(await withSpan('SQL SELECT', {}, async () => current()), undefined, 'ngoài yêu cầu, withSpan không tạo span gốc')
  const root = await withSpan('archive daily', { root: true }, async () => current().span.spanContext().traceId)
  await flush()
  assert.ok(!allSpans().find((s) => s.traceId === root).parentSpanId)
})

test('việc của bridge ghi người làm là chính bridge và mang mã truy vết, không nhân danh người gọi (không còn SET LOCAL)', async () => {
  assert.equal(adminHeaders(undefined)['x-hasura-dx-actor'], 'workflow-bridge')
  assert.equal(adminHeaders(undefined)['x-hasura-dx-trace-id'], undefined, 'ngoài yêu cầu: không có mã truy vết')
  const { req, res } = fakeReqRes({ authorization: 'Bearer x.eyJzdWIiOiJ1c2VyLTIifQ.y' })
  await serveTraced(req, res, async () => {
    const h = adminHeaders()
    assert.equal(h['x-hasura-dx-actor'], 'workflow-bridge', 'token của người gọi không đổi người làm của việc hệ thống')
    assert.equal(h['x-hasura-dx-trace-id'], traceIdOf(current().span))
    assert.equal(Object.keys(h).filter((k) => /user-id|dx-role/.test(k)).length, 0)
  })
})
