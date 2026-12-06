// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Đa ngôn ngữ vi/en không thêm thư viện: một bảng khoá, ngôn ngữ lưu ở trình duyệt.
// Mọi màn hình đều dịch qua t(); ca web/src/hardcoded.test.js chặn chữ Việt viết thẳng quay lại.

import { reactive } from 'vue'
import { MESSAGES } from './messages.js'

let saved = 'vi'
try { saved = localStorage.getItem('lang') || 'vi' } catch { /* chặn lưu trữ: dùng mặc định */ }
export const i18n = reactive({ lang: saved in MESSAGES ? saved : 'vi' })

/** Dịch một khóa; `{tên}` trong chuỗi được thay bằng giá trị trong `params`. */
export const t = (key, params) => {
  const text = MESSAGES[i18n.lang][key] ?? MESSAGES.vi[key] ?? key
  return params ? text.replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m) : text
}
/** Ngôn ngữ cho định dạng số và ngày giờ của trình duyệt. */
export const locale = () => (i18n.lang === 'en' ? 'en-GB' : 'vi-VN')

/** Định dạng ngày duy nhất của giao diện: luôn 20/11/2026 (năm đủ 4 số), thêm giờ phút khi cần. */
export function formatDate(value, withTime = false) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value) // ngày thuần đọc theo giờ địa phương, không lệch sang hôm trước
  return date.toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', ...(withTime && { hour: '2-digit', minute: '2-digit' }) })
}

export function setLang(lang) {
  i18n.lang = lang
  document.documentElement.lang = lang
  try { localStorage.setItem('lang', lang) } catch { /* không lưu được thì thôi */ }
}
