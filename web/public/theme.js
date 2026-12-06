// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Áp chủ đề Sáng / Tối đã lưu trước khi trang vẽ lần đầu, để không nháy màu. Tệp riêng vì CSP chỉ cho script cùng nguồn.
try { document.documentElement.dataset.theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light' } catch { document.documentElement.dataset.theme = 'light' }
