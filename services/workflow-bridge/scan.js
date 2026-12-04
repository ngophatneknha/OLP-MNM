// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm dịch mã độc cho tệp tải lên bằng ClamAV (clamd, lệnh INSTREAM) qua thư viện clamscan (MIT). "Đóng khi lỗi": không hỏi được
// trạm kiểm dịch hay trạm trả lời không rõ ràng thì tệp bị từ chối, không bao giờ cho qua vì lý do trạm hỏng.
import { Readable } from 'node:stream'
import NodeClam from 'clamscan'

const { CLAMAV_HOST = 'clamav', CLAMAV_PORT = '3310' } = process.env
const clients = new Map()
const client = (host, port) => {
  const key = `${host}:${port}`
  // bypassTest: không PING clamd lúc khởi tạo; trạm chưa chạy thì lỗi ở lần quét, không làm hỏng bộ quét đã lưu.
  if (!clients.has(key)) clients.set(key, new NodeClam().init({ preference: 'clamdscan', clamscan: { active: false },
    clamdscan: { host, port, timeout: 30_000, localFallback: false, bypassTest: true, active: true } }))
  return clients.get(key)
}

/** Trả { clean: true } hoặc { clean: false, signature }; ném lỗi nếu clamd không trả lời hay trả lời lạ. */
export async function scan(buffer, host = CLAMAV_HOST, port = Number(CLAMAV_PORT)) {
  const { isInfected, viruses, resultString } = await (await client(host, port)).scanStream(Readable.from([buffer]))
  if (isInfected === false) return { clean: true }
  if (isInfected === true) return { clean: false, signature: viruses[0] }
  throw new Error(`clamd trả lời lạ: ${resultString || '(rỗng)'}`)
}
