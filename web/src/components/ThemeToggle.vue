<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Nút chuyển Sáng / Tối: icon Mặt trời hoặc Mặt trăng, bấm thì icon xoay rồi màn hình mới mở rộng thành hình tròn từ tâm nút
(View Transitions, 400ms, không viền, không bộ lọc). Chủ đề lưu ở localStorage khóa "theme".
-->
<script setup>
import { nextTick, ref } from 'vue'
import { Sun, Moon } from 'lucide-vue-next'
import { t } from '../i18n.js'

const root = document.documentElement
const theme = ref(root.dataset.theme === 'dark' ? 'dark' : 'light')
const btn = ref(null)

function apply(next) {
  theme.value = next
  root.dataset.theme = next
  try { localStorage.setItem('theme', next) } catch { /* chế độ riêng tư: bỏ qua */ }
  nextTick(() => btn.value?.firstElementChild?.animate({ transform: ['rotate(-90deg) scale(0.6)', 'rotate(0) scale(1)'] }, { duration: 300, easing: 'ease-out' }))
}

function toggle() {
  const next = theme.value === 'dark' ? 'light' : 'dark'
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(next); return }
  const r = btn.value.getBoundingClientRect()
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  const max = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  root.classList.add('theme-switching')
  const vt = document.startViewTransition(() => apply(next))
  vt.ready.then(() => root.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${max}px at ${x}px ${y}px)`] },
    { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
  )).catch(() => {})
  vt.finished.finally(() => root.classList.remove('theme-switching'))
}
</script>

<template>
  <button ref="btn" type="button" class="inline-grid size-[30px] shrink-0 place-items-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-hover dark:border-white/10 dark:text-zinc-400" :aria-label="t('nav.theme')" @click="toggle">
    <Moon v-if="theme === 'dark'" :size="16" :stroke-width="1.6" aria-hidden="true" />
    <Sun v-else :size="16" :stroke-width="1.6" aria-hidden="true" />
  </button>
</template>
