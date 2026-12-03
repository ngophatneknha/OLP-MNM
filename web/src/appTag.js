// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0

// Màu nhãn và tên ngắn theo khóa quy trình; quy trình khác hiện tên đầy đủ, màu xám.
import { t } from './i18n.js'
import { MESSAGES } from './messages.js'

export const TAG = { tam_ung: 'tag-sky', nghi_phep: 'tag-emerald', mua_thiet_bi: 'tag-amber', thanh_toan: 'tag-teal' }
export const DOT = { tam_ung: 'bg-sky-500', nghi_phep: 'bg-emerald-500', mua_thiet_bi: 'bg-amber-500', thanh_toan: 'bg-teal-500' }
export const shortName = (a) => (`home.quick.${a.key}` in MESSAGES.vi ? t(`home.quick.${a.key}`) : a.name)
