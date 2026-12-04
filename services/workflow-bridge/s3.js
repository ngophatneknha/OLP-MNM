// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Gọi kho S3 (SeaweedFS) có xác thực AWS Signature V4; chữ ký do thư viện aws4 (MIT) tính, thân tin được băm vào chữ ký.
import aws4 from 'aws4'

const { S3_URL = 'http://seaweedfs:8333', S3_ACCESS_KEY, S3_SECRET_KEY, S3_REGION = 'us-east-1' } = process.env

/** Trả các tiêu đề đã ký (host, x-amz-date, x-amz-content-sha256, authorization, …) cho một yêu cầu S3. */
export function sign({ method, url, headers = {}, body, accessKey, secretKey, region = 'us-east-1' }) {
  const u = new URL(url)
  return aws4.sign({ host: u.host, path: u.pathname + u.search, method, headers, body, service: 's3', region },
    { accessKeyId: accessKey, secretAccessKey: secretKey }).headers
}

/** fetch tới kho S3 với chữ ký; path dạng `/dxlab/khóa`. Thiếu khóa truy cập thì gửi không ký (kho phải tự chặn).
 *  `target` đổi sang một kho S3 khác (ví dụ kho giữ mốc neo ở máy khác, khóa riêng): { url, accessKey, secretKey, region }. */
export function s3fetch(path, { method = 'GET', body, signal, target = {} } = {}) {
  const { url: base = S3_URL, accessKey = S3_ACCESS_KEY, secretKey = S3_SECRET_KEY, region = S3_REGION } = target
  const url = `${base}${path}`
  if (!(accessKey && secretKey)) return fetch(url, { method, body, signal })
  const signed = sign({ method, url, body, headers: body === undefined ? {} : { 'content-type': 'application/octet-stream' }, accessKey, secretKey, region })
  const { Host, 'Content-Length': _length, ...headers } = signed // fetch tự đặt Host và độ dài; giá trị đã nằm trong chữ ký
  return fetch(url, { method, body, headers, signal })
}
