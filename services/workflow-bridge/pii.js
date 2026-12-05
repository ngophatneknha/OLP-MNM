// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Ẩn thông tin định danh cá nhân (PII) trước khi văn bản rời khỏi hệ thống, cụ thể là gửi tới máy chủ AI.
// shortcut: nhận dạng bằng mẫu (email, điện thoại VN, CCCD, số thẻ, CMND/hộ chiếu/BHXH/ngày sinh có nhãn); không nhận ra họ tên hay địa chỉ.
// Cần bắt cả tên: thêm bước nhận dạng thực thể có tên (NER) chạy tại chỗ.

// Nhãn đi kèm giúp phân biệt số định danh với số đo, mã hồ sơ, năm, số tiền.
const NHAN = String.raw`\s*(?:(?:số|so|no\.?|number)\s*)?[:#=-]?\s*`

// Điện thoại VN: tiền tố 0, 84 hoặc +84, rồi 9 đến 10 chữ số, dấu cách/chấm/gạch/ngoặc tùy ý giữa các nhóm.
const maskPhone = (m) => {
  // Số tiền dạng 84.000.000.000 không phải số điện thoại.
  if (/^84(?:\.\d{3}){3}$/.test(m.replace(/^\(/, ''))) return m
  return '[SĐT]'
}

const RULES = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[EMAIL]'],
  // Số định danh có nhãn đứng trước (giữ nhãn, che phần số).
  [new RegExp(String.raw`((?<![\p{L}\d])(?:CMND|CMT(?:ND)?|chứng minh(?: nhân dân| thư)?)${NHAN})\d{9}(?!\d)`, 'giu'), '$1[CMND]'],
  [new RegExp(String.raw`((?<![\p{L}\d])(?:hộ chiếu|ho chieu|passport)${NHAN})[A-Z]{1,2}\d{6,8}(?![\w])`, 'giu'), '$1[HỘ CHIẾU]'],
  [new RegExp(String.raw`((?<![\p{L}\d])(?:BHXH|BHYT|bảo hiểm xã hội)${NHAN})\d{10}(?!\d)`, 'giu'), '$1[BHXH]'],
  [new RegExp(String.raw`((?<![\p{L}\d])(?:sinh|DOB|birth(?:day)?|date of birth)(?:\s*(?:ngày|nhật|on))?\s*[:=-]?\s*)(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?!\d)`, 'giu'), '$1[NGÀY SINH]'],
  // Dạng dài và cụ thể trước: thẻ, rồi CCCD, rồi mới tới điện thoại.
  [/\b\d{4}(?:[ -]\d{4}){2,3}(?:[ -]\d{1,4})?\b|\b\d{13,19}\b/g, '[SỐ THẺ]'],
  [/(?<![\w+.,-])\d{3}(?:[ -]?\d{3}){3}(?![\d-])/g, '[CCCD]'],
  [/(?<![\w+.,])\(?(?:\+84|0084|84|0)(?:[ .()-]*\d){9,10}(?!\d)/g, maskPhone],
]

export const maskPii = (text) => RULES.reduce((s, [re, to]) => s.replace(re, to), String(text ?? ''))

/** Áp dụng cho danh sách tin nhắn gửi tới AI (chỉ đụng tới nội dung chữ). */
export const maskMessages = (messages) => messages.map((m) => {
  if (typeof m.content === 'string') return { ...m, content: maskPii(m.content) }
  // Nội dung dạng mảng phần (văn bản + ảnh): che phần chữ.
  if (Array.isArray(m.content)) return { ...m, content: m.content.map((p) => (p && typeof p.text === 'string' ? { ...p, text: maskPii(p.text) } : p)) }
  return m
})
