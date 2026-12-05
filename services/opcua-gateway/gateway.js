// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Cổng OPC UA (profile opcua): nối tới máy chủ OPC UA của nhà máy (PLC, SCADA), đăng ký theo dõi các nút đã khai báo và chuyển mỗi
// số đo thành POST /telemetry/<mã cảm biến> tới workflow-bridge kèm token thiết bị của cảm biến đó. Nhờ vậy xác thực, kiểm dữ liệu,
// mở hồ sơ sửa chữa khi vượt ngưỡng, thông báo thời gian thực và thuê bao NGSI-LD giống hệt đường HTTP và MQTT.
//
// Ngược với MQTT (thiết bị đẩy lên cổng), ở OPC UA cổng là MÁY KHÁCH: PLC là máy chủ, cổng hỏi và nhận thông báo đổi giá trị.
// An toàn:
//   - Chỉ kênh mã hóa và ký (SignAndEncrypt, mặc định Basic256Sha256). Máy chủ chỉ có kênh None thì cổng không nối.
//   - Cổng có chứng thư riêng (tự sinh lần đầu, nằm ở volume /pki); chỉ tin máy chủ có chứng thư đã được đặt vào /pki/trusted
//     (OPCUA_TRUST_CERT chép một chứng thư vào đó lúc khởi động). Chứng thư lạ bị từ chối, không tự nhận.
//   - Tên và mật khẩu OPC UA (OPCUA_USER, OPCUA_PASSWORD) nếu máy chủ đòi; đi trong kênh đã mã hóa.
// Cấu hình (biến môi trường):
//   OPCUA_ENDPOINT  opc.tcp://máy:cổng/đường-dẫn
//   OPCUA_MAP       JSON: [{"node": "ns=1;s=lo_hoi_1.nhiet_do", "sensor": "<mã cảm biến>", "token": "<token thiết bị>"}, ...]
//   OPCUA_SECURITY_POLICY  Basic256Sha256 (mặc định) | Aes128_Sha256_RsaOaep | Aes256_Sha256_RsaPss
//   OPCUA_SAMPLING_MS      chu kỳ lấy mẫu mong muốn (mặc định 1000)
// shortcut: số đo chỉ giữ trong bộ nhớ khi bridge không trả lời (tối đa 1000 số đo mỗi cảm biến, thử lại theo nhịp); cổng chỉ đọc,
// không ghi xuống PLC; chưa duyệt (browse) tự động, phải khai từng nút.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { OPCUACertificateManager } from 'node-opcua-certificate-manager'
import {
  OPCUAClient, MessageSecurityMode, SecurityPolicy, AttributeIds, TimestampsToReturn, UserTokenType,
} from 'node-opcua-client'

const SENSOR = /^[a-z][a-z0-9_]{1,30}$/ // giống mã cảm biến ở workflow-bridge
const POLICIES = { Basic256Sha256: SecurityPolicy.Basic256Sha256, Aes128_Sha256_RsaOaep: SecurityPolicy.Aes128_Sha256_RsaOaep, Aes256_Sha256_RsaPss: SecurityPolicy.Aes256_Sha256_RsaPss }
const MAX_QUEUE = 1000
export const APP_URI = 'urn:dxlab:opcua-gateway'
const BATCH = 100 // /telemetry nhận tối đa 100 số đo mỗi lần
const SKEW_MS = 5 * 60_000 // /telemetry từ chối giờ đo ở tương lai quá 5 phút

/** Đọc và kiểm cấu hình; sai thì ném lỗi có lời giải thích (cổng không chạy với cấu hình sai). */
export function parseConfig(env = process.env) {
  if (!/^opc\.tcp:\/\/[^/\s]+(\/\S*)?$/.test(env.OPCUA_ENDPOINT ?? '')) throw new Error('OPCUA_ENDPOINT phải có dạng opc.tcp://máy:cổng/đường-dẫn')
  const policy = env.OPCUA_SECURITY_POLICY || 'Basic256Sha256'
  if (!POLICIES[policy]) throw new Error(`OPCUA_SECURITY_POLICY phải là một trong ${Object.keys(POLICIES).join(', ')} (không nhận None, Basic128Rsa15, Basic256: không an toàn)`)
  let map
  try { map = JSON.parse(env.OPCUA_MAP || '[]') } catch { throw new Error('OPCUA_MAP phải là JSON') }
  if (!Array.isArray(map) || map.length === 0 || map.length > 500) throw new Error('OPCUA_MAP phải là mảng 1 đến 500 phần tử {node, sensor, token}')
  const seen = new Set()
  for (const m of map) {
    if (typeof m?.node !== 'string' || !/^(ns=\d+;)?[isgb]=.+$/.test(m.node)) throw new Error(`Mã nút OPC UA không hợp lệ: ${JSON.stringify(m?.node)} (vd. ns=1;s=lo_hoi_1.nhiet_do)`)
    if (!SENSOR.test(m.sensor ?? '')) throw new Error(`Mã cảm biến không hợp lệ: ${JSON.stringify(m.sensor)}`)
    if (typeof m.token !== 'string' || m.token.length < 20) throw new Error(`Thiếu token thiết bị của cảm biến ${m.sensor}`)
    if (seen.has(m.node)) throw new Error(`Nút ${m.node} khai hai lần`)
    seen.add(m.node)
  }
  const sampling = Number(env.OPCUA_SAMPLING_MS || 1000)
  if (!Number.isInteger(sampling) || sampling < 100 || sampling > 3_600_000) throw new Error('OPCUA_SAMPLING_MS phải từ 100 đến 3600000')
  if (Boolean(env.OPCUA_USER) !== Boolean(env.OPCUA_PASSWORD)) throw new Error('Đặt cả OPCUA_USER và OPCUA_PASSWORD, hoặc bỏ trống cả hai (ẩn danh)')
  return {
    endpoint: env.OPCUA_ENDPOINT, policy, map, sampling,
    user: env.OPCUA_USER || null, password: env.OPCUA_PASSWORD || null,
    bridge: env.BRIDGE_URL || 'http://workflow-bridge:3000',
    pkiDir: env.OPCUA_PKI_DIR || '/pki', trustCert: env.OPCUA_TRUST_CERT || null,
  }
}

/** Số đo từ một DataValue của OPC UA; không phải số hoặc trạng thái không tốt thì null. Giờ đo ở tương lai quá xa thì bỏ (dùng giờ nhận). */
export function reading(dataValue, now = Date.now()) {
  if (!dataValue?.statusCode?.isGood?.()) return null
  const v = dataValue.value?.value
  const value = typeof v === 'bigint' ? Number(v) : v
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const at = (dataValue.sourceTimestamp ?? dataValue.serverTimestamp)?.getTime?.()
  return Number.isFinite(at) && at <= now + SKEW_MS ? { value, at: new Date(at).toISOString() } : { value }
}

/**
 * Hàng đợi gửi số đo theo cảm biến: gom số đo, mỗi lần gửi tối đa 100, bridge không trả lời thì giữ lại và thử lại ở nhịp sau.
 * Bridge trả 4xx (token sai, số đo sai) thì bỏ lô đó và ghi lỗi: gửi lại cũng vô ích.
 */
export function forwarder({ bridge, fetchImpl = fetch, log = console.error }) {
  const queues = new Map()
  const stats = { forwarded: 0, rejected: 0, dropped: 0, failures: 0, lastError: null }
  let busy = false
  const push = (m, r) => {
    const q = queues.get(m.sensor) ?? { m, items: [] }
    q.items.push(r)
    if (q.items.length > MAX_QUEUE) { q.items.shift(); stats.dropped += 1 }
    queues.set(m.sensor, q)
  }
  async function flush() {
    if (busy) return
    busy = true
    try {
      for (const q of queues.values()) {
        while (q.items.length) {
          const batch = q.items.slice(0, BATCH)
          let status
          try {
            const res = await fetchImpl(`${bridge}/telemetry/${q.m.sensor}`, {
              method: 'POST', headers: { 'content-type': 'application/json', 'x-sensor-token': q.m.token }, body: JSON.stringify(batch), signal: AbortSignal.timeout(10_000),
            })
            status = res.status
            await res.arrayBuffer()
          } catch (err) {
            stats.failures += 1
            stats.lastError = `bridge: ${err.cause?.code ?? err.message}`
            return // giữ hàng đợi, thử lại ở nhịp sau
          }
          if (status >= 500 || status === 429) { stats.failures += 1; stats.lastError = `bridge trả ${status}`; return }
          q.items.splice(0, batch.length)
          if (status >= 200 && status < 300) stats.forwarded += batch.length
          else { stats.rejected += batch.length; stats.lastError = `bridge từ chối ${q.m.sensor}: ${status}`; log(`Cảm biến ${q.m.sensor}: bridge trả ${status}, bỏ ${batch.length} số đo (kiểm token và mã cảm biến trong OPCUA_MAP)`) }
        }
      }
    } finally { busy = false }
  }
  return { push, flush, stats, pending: () => [...queues.values()].reduce((n, q) => n + q.items.length, 0) }
}

/** Nối tới máy chủ OPC UA, theo dõi các nút, chuyển số đo. Trả { state, stop() }. */
export async function startGateway(cfg, { fetchImpl = fetch, log = console.error, flushMs = 1000 } = {}) {
  const certificateManager = new OPCUACertificateManager({ rootFolder: cfg.pkiDir, automaticallyAcceptUnknownCertificate: false })
  await certificateManager.initialize()
  // Chứng thư máy chủ được tin: đặt sẵn trong /pki/trusted/certs, hoặc chép từ OPCUA_TRUST_CERT (chưa có tệp thì bỏ qua, chờ lần sau).
  if (cfg.trustCert && existsSync(cfg.trustCert)) await certificateManager.trustCertificate(pemOrDer(readFileSync(cfg.trustCert)))
  const fw = forwarder({ bridge: cfg.bridge, fetchImpl, log })
  const state = { connected: false, items: 0, error: null, stats: fw.stats, pending: fw.pending }
  const client = OPCUAClient.create({
    applicationName: 'DX-Lab OPC UA gateway',
    // URI cố định: mặc định node-opcua ghép tên máy (mã container), đổi sau mỗi lần tạo lại container nên lệch với chứng thư đã lưu
    // trong /pki; máy chủ chặt chẽ sẽ từ chối chứng thư có subjectAltName khác applicationUri.
    applicationUri: APP_URI,
    securityMode: MessageSecurityMode.SignAndEncrypt,
    securityPolicy: POLICIES[cfg.policy],
    endpointMustExist: true, // máy chủ không mở đúng kênh an toàn này thì không nối (không lùi về None)
    clientCertificateManager: certificateManager,
    keepSessionAlive: true,
    connectionStrategy: { initialDelay: 1000, maxDelay: 30_000, maxRetry: 1_000_000_000 },
  })
  client.on('connection_lost', () => { state.connected = false; state.error = 'mất kết nối, đang nối lại' })
  client.on('connection_reestablished', () => { state.connected = true; state.error = null })
  const timer = setInterval(() => { fw.flush().catch((err) => log(err)) }, flushMs)
  let session
  let stopped = false
  const stop = async () => {
    stopped = true
    clearInterval(timer)
    await fw.flush().catch(() => {})
    await session?.close().catch(() => {})
    await client.disconnect().catch(() => {})
  }
  try {
    await client.connect(cfg.endpoint)
    session = await client.createSession(cfg.user ? { type: UserTokenType.UserName, userName: cfg.user, password: cfg.password } : { type: UserTokenType.Anonymous })
    // Bản async: chờ máy chủ tạo xong subscription và từng mục theo dõi. Bản ClientSubscription.create tạo trễ một nhịp, phiên đóng
    // trước nhịp đó thì ném lỗi không bắt được và làm sập cả tiến trình.
    const sub = await session.createSubscription2({ requestedPublishingInterval: cfg.sampling, requestedLifetimeCount: 100, requestedMaxKeepAliveCount: 10, maxNotificationsPerPublish: 1000, publishingEnabled: true, priority: 10 })
    sub.on('internal_error', (err) => { state.error = `subscription: ${err.message}`; log(`Lỗi subscription OPC UA: ${err.message}`) })
    for (const m of cfg.map) {
      let item
      try {
        item = await sub.monitor({ nodeId: m.node, attributeId: AttributeIds.Value }, { samplingInterval: cfg.sampling, discardOldest: true, queueSize: 10 }, TimestampsToReturn.Both)
      } catch (err) {
        state.error = `nút ${m.node}: ${err.message}`
        log(`Không theo dõi được nút ${m.node}: ${err.message}`)
        continue
      }
      // Máy chủ không có nút này (BadNodeIdUnknown...): monitor() không ném lỗi mà trả mục có statusCode xấu.
      if (item.statusCode && !item.statusCode.isGood()) {
        state.error = `nút ${m.node}: ${item.statusCode.name}`
        log(`Không theo dõi được nút ${m.node}: ${item.statusCode.name}`)
        continue
      }
      item.on('changed', (dv) => { const r = reading(dv); if (r) fw.push(m, r) })
      item.on('err', (msg) => { state.error = `nút ${m.node}: ${msg}`; log(`Không theo dõi được nút ${m.node}: ${msg}`) })
      state.items += 1
    }
    state.connected = true
  } catch (err) {
    state.error = err.message
    if (!stopped) await stop()
    throw err
  }
  return { state, stop, client }
}

/** Chứng thư dạng PEM hoặc DER sang DER. */
function pemOrDer(buf) {
  const text = buf.toString('latin1')
  const m = text.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/)
  return m ? Buffer.from(m[1].replace(/\s+/g, ''), 'base64') : buf
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let cfg
  try { cfg = parseConfig() } catch (err) { console.error(`Cấu hình cổng OPC UA sai: ${err.message}`); process.exit(1) }
  mkdirSync(join(cfg.pkiDir, 'trusted', 'certs'), { recursive: true })
  let gw = null
  let lastError = null
  // Trạng thái cho kiểm tra sức khỏe, chỉ nghe 127.0.0.1 trong container.
  createServer((req, res) => {
    const body = gw ? { connected: gw.state.connected, items: gw.state.items, pending: gw.state.pending(), error: gw.state.error, ...gw.state.stats } : { connected: false, error: lastError }
    res.writeHead(req.url === '/healthz' && body.connected ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  }).listen(8090, '127.0.0.1')
  // Lần nối đầu thất bại (máy chủ chưa chạy, chứng thư chưa được tin) thì thử lại mãi, mỗi 10 giây, và ghi rõ lý do.
  for (;;) {
    try {
      gw = await startGateway(cfg)
      console.log(`Cổng OPC UA đã nối ${cfg.endpoint} (${cfg.policy}, SignAndEncrypt), theo dõi ${gw.state.items} nút`)
      break
    } catch (err) {
      lastError = err.message
      console.error(`Chưa nối được ${cfg.endpoint}: ${err.message}. Chứng thư của cổng: ${join(cfg.pkiDir, 'own', 'certs')} (máy chủ phải tin chứng thư này). Thử lại sau 10 giây.`)
      await new Promise((ok) => setTimeout(ok, 10_000))
    }
  }
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => gw.stop().finally(() => process.exit(0)))
}
