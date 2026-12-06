<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bản đồ cảm biến (không gian [D]): vị trí và trạng thái cảm biến, đọc qua đầu ra NGSI-LD của cổng API.
Không dùng nền bản đồ từ bên ngoài (chính sách CSP chỉ cho ảnh cùng nguồn): nền là ranh giới tỉnh, thành tự chứa
(public/basemap-vn.json, Natural Earth, có Hoàng Sa và Trường Sa), kèm lưới theo km, thanh tỉ lệ và hướng bắc; vị trí chiếu giữ đúng tỉ lệ. Cảnh báo khác trạng thái thường cả về màu lẫn hình (tam giác, không chỉ màu đỏ).
-->
<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Download } from 'lucide-vue-next'
import { download } from '../exporter.js'
import { getJson } from '../lib.js'
import { live } from '../live.js'
import { toPoints, projectEqual, shapePaths } from '../geo.js'
import { t } from '../i18n.js'

const W = 720
const H = 460
const entities = ref(null)
const hovered = ref('')
let timer
async function load() {
  try { entities.value = await getJson('/ngsi-ld/v1/entities?type=Device') } catch { entities.value = [] }
}
// Nền bản đồ cùng nguồn với trang; tải hỏng thì bản đồ vẫn vẽ điểm trên lưới như trước.
const basemap = ref(null)
async function loadBase() {
  try { const r = await fetch('/basemap-vn.json'); basemap.value = r.ok ? await r.json() : null } catch { basemap.value = null }
}
onMounted(() => { load(); loadBase(); timer = live(load) })
onUnmounted(() => timer?.())

const all = computed(() => toPoints(entities.value ?? []))
const view = computed(() => projectEqual(all.value, W, H))
const points = computed(() => view.value.points)
const shapes = computed(() => shapePaths(basemap.value, view.value.toXY, W, H))
const missing = computed(() => (entities.value?.length ?? 0) - points.value.length)
const alarms = computed(() => points.value.filter((p) => p.alarm).length)

// Bước lưới "đẹp" (1, 2, 5 nhân lũy thừa của 10 km) sao cho một ô rộng khoảng 90 px.
const stepKm = computed(() => {
  const raw = view.value.kmPerPx * 90
  if (!raw) return 1
  const mag = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? 10 * mag
})
const stepPx = computed(() => (view.value.kmPerPx ? stepKm.value / view.value.kmPerPx : 90))
const kmLabel = computed(() => (stepKm.value < 1 ? `${Math.round(stepKm.value * 1000)} m` : `${stepKm.value} km`))
const csv = () => ['name,lat,lon,value,unit,alarm', ...points.value.map((p) => [`"${p.name}"`, p.lat, p.lon, p.value ?? '', p.unit, p.alarm].join(','))].join('\n')
</script>

<template>
  <div class="page-head">
    <h1 class="page-title">{{ t('map.title') }}</h1>
    <div v-if="points.length" class="flex gap-2">
      <button type="button" class="btn-outline h-8" @click="download('cam-bien.csv', csv(), 'text/csv;charset=utf-8')"><Download :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('log.csv') }}</button>
      <button type="button" class="btn-outline h-8" @click="download('cam-bien.json', JSON.stringify(points.map(({ id, name, lat, lon, value, unit, alarm }) => ({ id, name, lat, lon, value, unit, alarm })), null, 2), 'application/json')"><Download :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('log.json') }}</button>
    </div>
  </div>
  <p v-if="entities === null" class="mt-6 text-pencil">{{ t('common.loading') }}</p>
  <p v-else-if="!points.length" class="panel mt-6 px-4 py-5 text-pencil">{{ t('map.empty') }}</p>
  <template v-else>
    <dl class="mt-5 grid grid-cols-3 gap-4">
      <div class="panel px-[18px] py-4"><dt class="text-[13px] text-zinc-600 dark:text-zinc-400">{{ t('map.sensors') }}</dt><dd class="num mt-1 text-[28px] font-semibold leading-tight">{{ points.length }}</dd></div>
      <div class="panel px-[18px] py-4"><dt class="text-[13px] text-zinc-600 dark:text-zinc-400">{{ t('map.ok') }}</dt><dd class="num mt-1 text-[28px] font-semibold leading-tight text-emerald-600 dark:text-emerald-400">{{ points.length - alarms }}</dd></div>
      <div class="panel px-[18px] py-4"><dt class="text-[13px] text-zinc-600 dark:text-zinc-400">{{ t('map.alarm') }}</dt><dd class="num mt-1 text-[28px] font-semibold leading-tight" :class="alarms ? 'text-rose-600 dark:text-rose-400' : ''">{{ alarms }}</dd></div>
    </dl>

    <div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <svg :viewBox="`0 0 ${W} ${H}`" class="panel h-full w-full bg-surface bg-[linear-gradient(var(--color-line)_1px,transparent_1px),linear-gradient(90deg,var(--color-line)_1px,transparent_1px)] bg-size-[40px_40px]" role="img" :aria-label="t('map.aria', { n: points.length, a: alarms })">
        <g fill="var(--color-ground)" stroke="var(--color-pencil)" stroke-width="1" stroke-opacity="0.45" stroke-linejoin="round">
          <path v-for="s in shapes" :key="s.code" :d="s.d"><title>{{ s.name }}</title></path>
        </g>
        <g v-for="p in points" :key="p.id" class="cursor-pointer" @mouseenter="hovered = p.id" @mouseleave="hovered = ''">
          <circle :cx="p.x" :cy="p.y" :r="hovered === p.id ? 24 : 18" :fill="p.alarm ? 'var(--color-seal)' : '#10b981'" fill-opacity="0.14" :class="p.alarm ? 'halo' : ''" />
          <circle :cx="p.x" :cy="p.y" r="6" :fill="p.alarm ? 'var(--color-seal)' : '#10b981'" stroke="var(--color-surface)" stroke-width="2.5" />
          <text :x="p.x + 14" :y="p.y + 4" font-size="12.5" font-weight="500" :fill="p.alarm ? 'var(--color-seal)' : 'var(--color-ink)'" stroke="var(--color-surface)" stroke-width="4" paint-order="stroke">{{ p.name }} • {{ p.value ?? '—' }}{{ p.unit }}</text>
        </g>
        <g transform="translate(24 428)" font-size="12" fill="var(--color-ink)">
          <path :d="`M0 0 V-6 H${stepPx} V0`" fill="none" stroke="var(--color-ink)" stroke-width="2" />
          <text :x="stepPx + 8" y="0" class="num">{{ kmLabel }}</text>
        </g>
      </svg>

      <ul class="flex flex-col gap-3">
        <li v-for="p in [...points].sort((a, b) => b.alarm - a.alarm)" :key="p.id">
          <button type="button" class="card flex min-h-[204px] w-full flex-col px-[18px] py-4 text-left transition-colors" :class="[p.alarm ? '!border-rose-500/50' : '', hovered === p.id ? 'bg-hover' : '']" @mouseenter="hovered = p.id" @mouseleave="hovered = ''" @focus="hovered = p.id" @blur="hovered = ''">
            <span class="flex w-full items-start justify-between gap-3">
              <span class="min-w-0"><span class="block truncate text-[14px] font-medium">{{ p.name }}</span><span class="num mt-1 block text-[12.5px] text-pencil">{{ p.lat.toFixed(4) }}, {{ p.lon.toFixed(4) }}</span></span>
              <span class="tag shrink-0" :class="p.alarm ? 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-400' : 'tag-emerald'">{{ p.alarm ? t('map.over') : t('map.normal') }}</span>
            </span>
            <span class="mt-auto flex w-full items-end justify-between">
              <span class="num text-[32px] font-semibold leading-none" :class="p.alarm ? 'text-rose-600 dark:text-rose-400' : ''">{{ p.value ?? '—' }}<span class="ml-0.5 text-xs font-normal text-pencil">{{ p.unit }}</span></span>
              <span class="mb-2 flex items-center" :class="p.alarm ? 'text-rose-500' : 'text-emerald-600'" aria-hidden="true"><span class="h-px w-24 bg-current opacity-70" /><span class="size-2 rounded-full bg-current" /></span>
            </span>
          </button>
        </li>
      </ul>
    </div>
    <p v-if="missing > 0" class="mt-3 text-sm text-pencil">{{ t('map.missing', { n: missing }) }}</p>
  </template>
</template>

<style scoped>
.halo { animation: halo 2.4s ease-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes halo { 0% { transform: scale(0.8); opacity: 0.35; } 100% { transform: scale(1.5); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .halo { animation: none; } }
</style>
