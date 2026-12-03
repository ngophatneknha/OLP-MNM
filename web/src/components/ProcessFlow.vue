<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Sơ đồ quy trình: bắt đầu, từng bước, kết thúc, nối bằng mũi tên. Bước có điều kiện có đường vòng bỏ qua.
Khi có hồ sơ, từng bước mang trạng thái (đã ký, đang chờ, bỏ qua, từ chối, chưa tới) và bước đang chờ
nhấp nháy nhẹ; hồ sơ nhảy bước thì sơ đồ đổi theo ở lần cập nhật kế tiếp (vài giây). Không truyền
`submission` thì đây là bản xem trước của quy trình. Trạng thái luôn có chữ hoặc ký hiệu đi kèm, không chỉ dựa vào màu.
-->
<script setup>
import { computed } from 'vue'
import { flowLayout, stepStates } from '../flow.js'
import { t } from '../i18n.js'
import { ROLE_LABEL, conditionText } from '../lib.js'

const props = defineProps({
  spec: { type: Object, required: true },
  submission: { type: Object, default: null },
})

const states = computed(() => stepStates(props.spec, props.submission))
const layout = computed(() => flowLayout(states.value, { nodeW: 236, nodeH: 82, gap: 64, startW: 124, endW: 72, stagger: 41 }))
const BAR = { manager: 'fill-sky-500', director: 'fill-emerald-500', accountant: 'fill-amber-500' }
const cond = (step) => (step.when ? t('chain.cond', { c: conditionText(props.spec, step) }) : t('chain.cond', { c: t('flow.always') }))
const GLYPH = { signed: '✓', refused: '✕', waiting: '…', skipped: '–' }
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text)
</script>

<template>
  <div class="overflow-x-auto rounded-xl border border-line bg-surface" role="group" :aria-label="t('flow.label')">
    <svg :viewBox="`0 0 ${layout.width} ${layout.height}`" :width="layout.width" :height="layout.height" class="mx-auto block max-w-none" role="img" :aria-label="t('flow.label')">
      <defs>
        <marker id="flow-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L8 4 L0 8 z" class="fill-pencil" />
        </marker>
      </defs>

      <pattern id="flow-dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.9" class="fill-zinc-300 dark:fill-zinc-700" /></pattern>
      <rect width="100%" height="100%" fill="url(#flow-dots)" />
      <path v-for="b in layout.bypasses" :key="'by-' + b.key" :d="`M ${b.from} ${b.y} C ${b.from + 30} ${b.top}, ${b.to - 30} ${b.top}, ${b.to} ${b.y2}`" fill="none" class="stroke-zinc-300 dark:stroke-zinc-600" stroke-width="1.2" stroke-dasharray="5 4" />
      <path v-for="(l, i) in layout.links" :key="'ln-' + i" :d="`M ${l.x1} ${l.y} C ${l.x1 + (l.x2 - l.x1) / 2} ${l.y}, ${l.x1 + (l.x2 - l.x1) / 2} ${l.y2}, ${l.x2} ${l.y2}`" fill="none" class="stroke-zinc-300 dark:stroke-zinc-600" stroke-width="1.5" />
      <template v-for="l in layout.links" :key="'pt-' + l.x1">
        <circle :cx="l.x1" :cy="l.y" r="3.5" class="fill-surface stroke-zinc-300 dark:stroke-zinc-600" />
        <circle :cx="l.x2" :cy="l.y2" r="3.5" class="fill-surface stroke-zinc-300 dark:stroke-zinc-600" />
      </template>

      <g>
        <rect :x="layout.start.cx - layout.start.w / 2" :y="layout.start.cy - 15" :width="layout.start.w" height="30" rx="15" class="fill-surface stroke-line" />
        <circle :cx="layout.start.cx - layout.start.w / 2 + 14" :cy="layout.start.cy" r="5" class="fill-emerald-600" />
        <text :x="layout.start.cx - layout.start.w / 2 + 26" :y="layout.start.cy + 4" class="fill-ink text-[12.5px]">{{ t('chain.start') }}</text>
      </g>
      <g>
        <rect :x="layout.end.cx - layout.end.w / 2" :y="layout.end.cy - 15" :width="layout.end.w" height="30" rx="15" class="fill-surface stroke-line" />
        <circle :cx="layout.end.cx - layout.end.w / 2 + 14" :cy="layout.end.cy" r="5" class="fill-surface stroke-emerald-600" stroke-width="1.5" />
        <text :x="layout.end.cx - layout.end.w / 2 + 26" :y="layout.end.cy + 4" class="fill-ink text-[12.5px]">{{ t('flow.end') }}</text>
      </g>

      <g v-for="n in layout.nodes" :key="n.step.key">
        <title>{{ n.step.name }} ({{ ROLE_LABEL[n.step.role] ?? n.step.role }}): {{ t('flow.' + n.step.state) }}</title>
        <rect
          :x="n.x" :y="n.y" :width="n.w" :height="n.h" rx="8" stroke-width="1.5"
          :class="[
            n.step.state === 'waiting' ? 'fill-pen-wash stroke-pen motion-safe:animate-pulse'
              : n.step.state === 'signed' ? 'fill-done-wash stroke-done'
              : n.step.state === 'refused' ? 'fill-seal-wash stroke-seal'
              : 'fill-surface stroke-line',
          ]"
          :stroke-dasharray="n.step.state === 'skipped' ? '5 4' : null"
        />
        <rect :x="n.x" :y="n.y" width="3" :height="n.h" :class="BAR[n.step.role] ?? 'fill-zinc-400'" />
        <rect :x="n.x + 14" :y="n.y + 12" width="24" height="24" rx="6" :class="n.step.role === 'director' ? 'fill-emerald-100 dark:fill-emerald-500/20' : 'fill-sky-100 dark:fill-sky-500/20'" />
        <circle :cx="n.x + 26" :cy="n.y + 24" r="4" fill="none" :class="n.step.role === 'director' ? 'stroke-emerald-600' : 'stroke-sky-600'" stroke-width="1.5" />
        <text :x="n.x + 46" :y="n.y + 24" class="fill-ink text-[13.5px] font-semibold" :class="{ 'fill-pencil': n.step.state === 'skipped' }">{{ clip(n.step.name, 24) }}</text>
        <text :x="n.x + 46" :y="n.y + 41" class="fill-pencil text-[11.5px]">{{ clip(ROLE_LABEL[n.step.role] ?? n.step.role, 26) }}</text>
        <rect :x="n.x + 1" :y="n.y + n.h - 28" :width="n.w - 2" height="27" class="fill-hover" />
        <text :x="n.x + 14" :y="n.y + n.h - 10" class="fill-pencil text-[11px]">{{ clip(cond(n.step), 40) }}</text>
        <text v-if="GLYPH[n.step.state]" :x="n.x + n.w - 12" :y="n.y + 24" text-anchor="end" class="text-[14px] font-bold" :class="n.step.state === 'signed' ? 'fill-done' : n.step.state === 'refused' ? 'fill-seal' : 'fill-pen'">{{ GLYPH[n.step.state] }}</text>
      </g>
    </svg>
  </div>
  <ul v-if="submission" class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-pencil" :aria-label="t('flow.legend')">
    <li>✓ {{ t('flow.signed') }}</li><li>… {{ t('flow.waiting') }}</li><li>– {{ t('flow.skipped') }}</li><li>✕ {{ t('flow.refused') }}</li>
  </ul>
</template>
