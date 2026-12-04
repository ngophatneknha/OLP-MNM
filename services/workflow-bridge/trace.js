// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Truy vết phân tán bằng OpenTelemetry JS (Apache-2.0): @opentelemetry/api, sdk-trace, context-async-hooks, core (W3C Trace Context)
// và exporter-trace-otlp-http.
//  - Nhận mã truy vết từ tiêu đề W3C `traceparent` do cổng APISIX gửi xuống (plugin opentelemetry), hoặc tự tạo nếu gọi thẳng.
//  - Mỗi yêu cầu là một span SERVER; mỗi lần gọi ra ngoài bằng fetch (Hasura, Flowable, SeaweedFS, Meilisearch...) là một span
//    CLIENT con và mang `traceparent` sang dịch vụ đó; mỗi câu SQL là một span có tên lệnh (không ghi nội dung câu lệnh).
//  - Span gửi theo lô bằng OTLP/HTTP JSON tới OTEL_EXPORTER_OTLP_ENDPOINT (Jaeger, profile logs). Trống là không gửi, nhưng
//    mã truy vết vẫn được tạo để ghi vào nhật ký truy cập và audit_log. Cổng không lấy mẫu (cờ 00) thì bridge cũng không lấy mẫu.
//  - Không ghi PII hay bí mật vào span: đường dẫn bỏ chuỗi truy vấn và đã che PII, không ghi thân yêu cầu, tiêu đề hay câu SQL.
import { context, propagation, trace, ROOT_CONTEXT, SpanKind, SpanStatusCode } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { TracerProvider, BatchSpanProcessor, ParentBasedSampler, AlwaysOnSampler, AlwaysOffSampler } from '@opentelemetry/sdk-trace'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { maskPii } from './pii.js'

const { OTEL_EXPORTER_OTLP_ENDPOINT = '', OTEL_SERVICE_NAME = 'workflow-bridge' } = process.env
const KIND = { internal: SpanKind.INTERNAL, server: SpanKind.SERVER, client: SpanKind.CLIENT }

// Hàng chờ tối đa 256 span (đầy thì bỏ span mới, không làm chậm nghiệp vụ), mỗi giây gửi một lô.
const provider = new TracerProvider({
  resource: resourceFromAttributes({ 'service.name': OTEL_SERVICE_NAME }),
  sampler: new ParentBasedSampler({ root: OTEL_EXPORTER_OTLP_ENDPOINT ? new AlwaysOnSampler() : new AlwaysOffSampler() }),
  spanProcessors: OTEL_EXPORTER_OTLP_ENDPOINT
    ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: `${OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, '')}/v1/traces`, timeoutMillis: 3000 }),
      maxQueueSize: 256, maxExportBatchSize: 256, scheduledDelayMillis: 1000 })]
    : [],
})
trace.setGlobalTracerProvider(provider)
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
propagation.setGlobalPropagator(new W3CTraceContextPropagator())
const tracer = trace.getTracer('dxlab-workflow-bridge')
const realFetch = globalThis.fetch

/** Ngữ cảnh hiện tại: { span } (span OpenTelemetry, kể cả span không lấy mẫu) hoặc undefined khi đang chạy ngoài yêu cầu. */
export const current = () => { const span = trace.getActiveSpan(); return span && { span } }
/** Mã truy vết (32 ký tự hex) của span. */
export const traceIdOf = (span) => span.spanContext().traceId
/** Mã truy vết trong tiêu đề traceparent (W3C Trace Context); sai dạng thì undefined. */
export const traceIdOfHeader = (traceparent) => trace.getSpanContext(propagation.extract(ROOT_CONTEXT, { traceparent }))?.traceId

/** Ghi kết quả vào span rồi đóng. */
function endSpan(span, { error, attributes } = {}) {
  if (attributes) span.setAttributes(attributes)
  if (error) span.setStatus({ code: SpanStatusCode.ERROR, message: String(error.message ?? error).slice(0, 200) })
  span.end()
}

/** Chạy fn trong một span con của ngữ cảnh hiện tại; ngoài yêu cầu chỉ tạo span gốc khi đặt opts.root. Lỗi được ghi vào span rồi ném lại. */
export async function withSpan(name, opts = {}, fn) {
  if (!trace.getActiveSpan() && !opts.root) return fn() // việc nền (đồng bộ chỉ mục, phát NATS mỗi giây) không mở chuỗi truy vết riêng cho từng câu SQL
  return tracer.startActiveSpan(name, { kind: KIND[opts.kind] ?? SpanKind.INTERNAL, attributes: opts.attributes }, async (span) => {
    try {
      const result = await fn()
      endSpan(span)
      return result
    } catch (err) {
      endSpan(span, { error: err })
      throw err
    }
  })
}

const safeDecode = (p) => { try { return decodeURIComponent(p) } catch { return p } }

/** Bọc một yêu cầu HTTP: span SERVER tiếp nối traceparent của cổng, trả lại traceparent cho bên gọi. */
export function serveTraced(req, res, fn) {
  if (req.method === 'GET' && req.url === '/' && !req.headers.traceparent) return fn() // kiểm tra sức khỏe của Docker mỗi 15 giây
  const path = maskPii(safeDecode(req.url.split('?')[0])).slice(0, 200)
  const parent = propagation.extract(ROOT_CONTEXT, { traceparent: req.headers.traceparent })
  const span = tracer.startSpan(`${req.method} /${path.split('/')[1] ?? ''}`, {
    kind: SpanKind.SERVER, attributes: { 'http.request.method': req.method, 'url.path': path },
  }, parent)
  const ctx = trace.setSpan(parent, span)
  const out = {}
  propagation.inject(ctx, out)
  res.setHeader('traceparent', out.traceparent)
  res.on('finish', () => endSpan(span, { error: res.statusCode >= 500 ? new Error(`HTTP ${res.statusCode}`) : undefined, attributes: { 'http.response.status_code': res.statusCode } }))
  return context.with(ctx, fn)
}

// Mọi lần gọi ra ngoài bằng fetch thành span CLIENT và mang traceparent. Ngoài ngữ cảnh yêu cầu thì gọi thẳng, không tạo span.
// Tự bọc thay vì dùng instrumentation-undici: gói đó ghi url.full kèm chuỗi truy vấn (có thể chứa PII).
globalThis.fetch = async function tracedFetch(input, init = {}) {
  if (!trace.getActiveSpan()) return realFetch(input, init)
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = (init.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
  const span = tracer.startSpan(`${method} ${url.host}`, {
    kind: SpanKind.CLIENT, attributes: { 'http.request.method': method, 'server.address': url.hostname, 'url.path': maskPii(safeDecode(url.pathname)).slice(0, 200) },
  })
  const headers = new Headers(init.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined))
  propagation.inject(trace.setSpan(context.active(), span), headers, { set: (h, k, v) => h.set(k, v) })
  try {
    const res = await realFetch(input, { ...init, headers })
    endSpan(span, { error: res.status >= 500 ? new Error(`HTTP ${res.status}`) : undefined, attributes: { 'http.response.status_code': res.status } })
    return res
  } catch (err) {
    endSpan(span, { error: err })
    throw err
  }
}

/** Gửi ngay các span đang chờ (dùng khi kiểm thử và trước khi tắt). */
export const flush = () => provider.forceFlush()
