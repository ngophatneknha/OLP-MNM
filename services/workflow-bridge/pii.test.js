// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maskPii } from './pii.js'

test('ẩn email, số điện thoại, CCCD, số thẻ', () => {
  assert.equal(maskPii('Liên hệ an.nguyen@congty.vn hoặc 0912 345 678, +84 912345678'), 'Liên hệ [EMAIL] hoặc [SĐT], [SĐT]')
  assert.equal(maskPii('CCCD 079123456789, thẻ 4111 1111 1111 1111'), 'CCCD [CCCD], thẻ [SỐ THẺ]')
})
test('không đụng tới số tiền và ngày thông thường', () => {
  const s = 'Chi 5000000 đồng ngày 2026-11-15, số lượng 120, mã hồ sơ 42'
  assert.equal(maskPii(s), s)
})

const che = (a, b) => assert.equal(maskPii(a), b)
test('điện thoại mọi cách nhóm', () => {
  che('091 234 5678', '[SĐT]')
  che('028 3822 1234', '[SĐT]')
  che('02838221234', '[SĐT]')
  che('(028) 3822 1234', '[SĐT]')
  che('0912.345.678', '[SĐT]')
  che('091-234-5678', '[SĐT]')
  che('gọi 0912345678 hoặc +84 912 345 678', 'gọi [SĐT] hoặc [SĐT]')
  che('84912345678', '[SĐT]')
})
test('CCCD có gạch, không sót đuôi', () => {
  che('001-234-567-890', '[CCCD]')
  che('001 234 567 890', '[CCCD]')
  che('CCCD 079123456789', 'CCCD [CCCD]')
})
test('CMND 9 số khi có nhãn', () => {
  che('CMND 123456789', 'CMND [CMND]')
  che('chứng minh nhân dân số: 123456789', 'chứng minh nhân dân số: [CMND]')
  che('CMT 123456789', 'CMT [CMND]')
  che('số 123456789', 'số 123456789') // thiếu nhãn: không che
})
test('hộ chiếu, BHXH, ngày sinh khi có nhãn', () => {
  che('hộ chiếu C1234567', 'hộ chiếu [HỘ CHIẾU]')
  che('Passport: B1234567', 'Passport: [HỘ CHIẾU]')
  che('BHXH 0123456789', 'BHXH [BHXH]')
  che('bảo hiểm xã hội số 0123456789', 'bảo hiểm xã hội số [BHXH]')
  che('ngày sinh 12/03/1990', 'ngày sinh [NGÀY SINH]')
  che('DOB: 12/03/1990', 'DOB: [NGÀY SINH]')
  che('sinh ngày 1990-03-12', 'sinh ngày [NGÀY SINH]')
})
test('nghịch: không che số đo, mã hồ sơ, năm, số tiền, ngày thường', () => {
  for (const s of [
    'nhiệt độ 36.5', 'mã HS-2026-000123', 'năm 2026', '1.500.000 đồng', '84.000.000.000 đồng', '100.000.000.000 đồng',
    'hộ chiếu của sinh viên', 'sinh viên nộp ngày 12/03/2026', 'hạn nộp 12/03/2026', 'độ ẩm 0.5, áp suất 1013.25 hPa',
  ]) che(s, s)
})
test('giữ nguyên các dạng đã che', () => {
  che('0912345678', '[SĐT]')
  che('+84 912 345 678', '[SĐT]')
  che('a@b.vn', '[EMAIL]')
  che('4111 1111 1111 1111', '[SỐ THẺ]')
})
test('maskMessages che cả nội dung dạng mảng', async () => {
  const { maskMessages } = await import('./pii.js')
  const [m] = maskMessages([{ role: 'user', content: [{ type: 'text', text: 'gọi 0912345678' }] }])
  assert.equal(m.content[0].text, 'gọi [SĐT]')
})
