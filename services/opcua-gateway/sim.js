// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Máy chủ OPC UA giả lập một nhà máy nhỏ (profile opcua-sim): đứng thay PLC/SCADA thật để chạy thử và kiểm thử cổng OPC UA.
// Chỉ mở kênh an toàn Basic256Sha256 + SignAndEncrypt (không có None); đặt OPCUA_PASSWORD thì đòi tên và mật khẩu.
// Các nút (ns=1):
//   ns=1;s=lo_hoi_1.nhiet_do    nhiệt độ lò hơi (°C), quanh 60
//   ns=1;s=tu_lanh_1.nhiet_do   nhiệt độ tủ lạnh kho (°C), quanh 4
// Đổi giá trị bằng tay (chạy thử, kiểm thử) qua cổng điều khiển chỉ nghe 127.0.0.1 TRONG container (không ra mạng nào):
//   docker compose ... exec opcua-sim wget -qO- --post-data '{"node":"ns=1;s=lo_hoi_1.nhiet_do","value":95}' http://127.0.0.1:8091/set
// shortcut: máy giả lập tự nhận mọi chứng thư máy khách (PLC thật phải được người vận hành tin chứng thư của cổng bằng tay).
import { createServer } from 'node:http'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { timingSafeEqual } from 'node:crypto'
import { OPCUAServer } from 'node-opcua-server'
import { OPCUACertificateManager } from 'node-opcua-certificate-manager'
import { MessageSecurityMode, SecurityPolicy, DataType, Variant } from 'node-opcua-client'

export const SIM_NODES = [
  { id: 'lo_hoi_1.nhiet_do', name: 'Nhiệt độ lò hơi 1', base: 60, swing: 2 },
  { id: 'tu_lanh_1.nhiet_do', name: 'Nhiệt độ tủ lạnh kho 1', base: 4, swing: 0.5 },
]

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/**
 * Dựng và chạy máy chủ. insecure: chỉ mở kênh None (dùng để kiểm cổng từ chối kênh không an toàn).
 * Trả { server, endpoint, certificateFile, set(node, value), stop() }.
 */
export async function startSim({ port = 4840, pkiDir = '/pki', host, user, password, insecure = false, intervalMs = 1000 } = {}) {
  const serverCertificateManager = new OPCUACertificateManager({ rootFolder: pkiDir, automaticallyAcceptUnknownCertificate: true })
  await serverCertificateManager.initialize()
  const server = new OPCUAServer({
    port,
    hostname: host,
    resourcePath: '/UA/dxlab',
    buildInfo: { productName: 'DX-Lab OPC UA simulator', buildNumber: '1' },
    serverInfo: { applicationUri: 'urn:dxlab:opcua-sim', productUri: 'urn:dxlab:opcua-sim', applicationName: { text: 'DX-Lab OPC UA simulator' } }, // URI cố định, không theo mã container
    serverCertificateManager,
    securityModes: insecure ? [MessageSecurityMode.None] : [MessageSecurityMode.SignAndEncrypt],
    securityPolicies: insecure ? [SecurityPolicy.None] : [SecurityPolicy.Basic256Sha256],
    allowAnonymous: !password,
    userManager: password ? { isValidUser: (u, p) => same(u ?? '', user ?? '') && same(p ?? '', password) } : undefined,
  })
  await server.initialize()
  const ns = server.engine.addressSpace.getOwnNamespace()
  const plant = ns.addFolder(server.engine.addressSpace.rootFolder.objects, { browseName: 'Nha_may' })
  const values = new Map()
  const overrides = new Map()
  for (const n of SIM_NODES) {
    values.set(n.id, n.base)
    ns.addVariable({
      componentOf: plant, browseName: n.id, displayName: n.name, nodeId: `s=${n.id}`, dataType: 'Double', minimumSamplingInterval: 100,
      value: { get: () => new Variant({ dataType: DataType.Double, value: overrides.get(n.id) ?? values.get(n.id) }) },
    })
  }
  let t = 0
  const timer = setInterval(() => {
    t += 1
    for (const n of SIM_NODES) values.set(n.id, Math.round((n.base + n.swing * Math.sin(t / 10)) * 100) / 100)
  }, intervalMs)
  await server.start()
  const set = (node, value) => {
    const id = String(node).replace(/^ns=1;s=/, '')
    if (!values.has(id)) return false
    if (value === null) overrides.delete(id)
    else overrides.set(id, Number(value))
    return true
  }
  return {
    server, set,
    endpoint: server.getEndpointUrl(),
    certificateFile: server.certificateFile,
    stop: async () => { clearInterval(timer); await server.shutdown(0) },
  }
}

/** Cổng điều khiển chỉ nghe 127.0.0.1 (trong container): POST /set {"node": "...", "value": số hoặc null}. */
function control(sim, port = 8091) {
  createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy() })
    req.on('end', () => {
      let ok = false
      try { const b = JSON.parse(body); ok = req.method === 'POST' && req.url === '/set' && (b.value === null || Number.isFinite(Number(b.value))) && sim.set(b.node, b.value) } catch { ok = false }
      res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' }).end(JSON.stringify({ ok }))
    })
  }).listen(port, '127.0.0.1')
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { OPCUA_PORT = '4840', OPCUA_USER = 'dxlab', OPCUA_PASSWORD = '', SIM_CERT_OUT = '/share/server.pem', SIM_HOST = 'opcua-sim' } = process.env
  const sim = await startSim({ port: Number(OPCUA_PORT), host: SIM_HOST, user: OPCUA_USER, password: OPCUA_PASSWORD })
  // Đưa chứng thư máy chủ ra volume chung để cổng OPC UA tin đúng máy chủ này (thay cho bước người vận hành tin chứng thư PLC).
  mkdirSync(dirname(SIM_CERT_OUT), { recursive: true })
  copyFileSync(sim.certificateFile, SIM_CERT_OUT)
  control(sim)
  console.log(`Máy giả lập OPC UA: ${sim.endpoint} (Basic256Sha256, SignAndEncrypt${OPCUA_PASSWORD ? ', tên và mật khẩu' : ', ẩn danh'})`)
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => sim.stop().finally(() => process.exit(0)))
}

