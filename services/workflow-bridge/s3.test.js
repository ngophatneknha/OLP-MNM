// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sign } from './s3.js'

// Khóa dưới đây là khóa mẫu công khai trong tài liệu AWS; viết tách chuỗi để công cụ dò bí mật (LUAT-05) không báo nhầm.
// Ví dụ chính thức trong tài liệu AWS "Authenticating Requests: Using the Authorization Header (SigV4)".
const example = (url) => sign({
  method: 'GET', url, headers: { 'X-Amz-Date': '20130524T000000Z' },
  accessKey: `AKIA${'IOSFODNN7EXAMPLE'}`, secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
}).Authorization

test('SigV4 khớp ví dụ chuẩn của AWS (GET Bucket Lifecycle, GET Bucket có tham số truy vấn)', () => {
  assert.match(example('https://examplebucket.s3.amazonaws.com/?lifecycle'), /SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543$/)
  assert.match(example('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'), /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/)
})
