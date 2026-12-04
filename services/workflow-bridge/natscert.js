// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Tạo CA riêng và chứng thư máy chủ TLS cho NATS (profile stream), chạy một lần bởi dịch vụ nats-certs trước khi NATS khởi động.
// Đã có tệp thì giữ nguyên (khởi động lại không đổi CA, bên nghe đã tin CA cũ vẫn kết nối được). Chứng thư dựng bằng newCa, newServerCert của pki.js (@peculiar/x509).
//   node natscert.js <thư mục>
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newCa, newServerCert } from './pki.js'

const dir = process.argv[2] ?? '/certs'
mkdirSync(dir, { recursive: true })
if (existsSync(join(dir, 'server.pem'))) {
  console.log(`Đã có chứng thư NATS ở ${dir}, giữ nguyên.`)
} else {
  const ca = await newCa('nats')
  const server = await newServerCert(ca, 'nats', ['nats', 'localhost', '127.0.0.1'])
  writeFileSync(join(dir, 'ca.pem'), ca.certPem)
  writeFileSync(join(dir, 'server.pem'), server.certPem)
  writeFileSync(join(dir, 'server-key.pem'), server.keyPem, { mode: 0o644 }) // NATS chạy bằng người dùng khác trong container riêng; volume chỉ gắn vào nats
  console.log(`Đã tạo CA và chứng thư máy chủ NATS ở ${dir}.`)
}
