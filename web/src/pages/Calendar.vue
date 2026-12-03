<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Lịch [H]: tab Tuần hoặc Tháng, chú giải màu theo loại hồ sơ, lưới tháng cạnh cột sự kiện ngày chọn và sắp tới trong 7 ngày.
-->
<script setup>
import { computed, onMounted, ref } from 'vue'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from 'lucide-vue-next'
import { gql, keyField, stepOf, whereIs, SUBMISSION_FIELDS } from '../lib.js'
import { t, i18n } from '../i18n.js'
import { TAG, DOT, shortName } from '../appTag.js'

const list = ref([])
const today = new Date()
const monthStart = () => new Date(today.getFullYear(), today.getMonth(), 1)
const cursor = ref(monthStart())
const selected = ref(new Date(today.getFullYear(), today.getMonth(), today.getDate()))
const view = ref('month')
onMounted(async () => {
  list.value = (await gql(`{ submission(order_by: {created_at: desc}, limit: 500) { ${SUBMISSION_FIELDS} } }`)).submission
})

const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
const byDay = computed(() => {
  const map = new Map()
  const add = (iso, kind, s) => { const k = dayKey(new Date(iso)); map.set(k, [...(map.get(k) ?? []), { kind, s }]) }
  for (const s of list.value) { add(s.created_at, 'sent', s); if (s.finished_at) add(s.finished_at, 'finished', s) }
  return map
})
const locale = computed(() => (i18n.lang === 'en' ? 'en-GB' : 'vi-VN'))
// Tuần bắt đầu từ thứ Hai, theo thói quen văn phòng Việt Nam.
const cells = computed(() => {
  const first = cursor.value
  const lead = (first.getDay() + 6) % 7
  const total = Math.ceil((lead + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) / 7) * 7
  return Array.from({ length: total }, (_, i) => {
    const date = new Date(first.getFullYear(), first.getMonth(), i - lead + 1)
    return { date, inMonth: date.getMonth() === first.getMonth(), items: byDay.value.get(dayKey(date)) ?? [] }
  })
})
// Tab Tuần chỉ giữ hàng chứa ngày đang chọn.
const shown = computed(() => {
  if (view.value === 'month') return cells.value
  const at = cells.value.findIndex((c) => dayKey(c.date) === dayKey(selected.value))
  const row = Math.floor((at < 0 ? 0 : at) / 7)
  return cells.value.slice(row * 7, row * 7 + 7)
})
const month = computed(() => cursor.value.toLocaleDateString(locale.value, { month: 'long' }))
const weekdays = computed(() => Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale.value, { weekday: 'short' })))
const shift = (n) => { cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + n, 1) }
const goToday = () => { cursor.value = monthStart(); selected.value = new Date(today.getFullYear(), today.getMonth(), today.getDate()) }
const isToday = (d) => dayKey(d) === dayKey(today)
const isSelected = (d) => dayKey(d) === dayKey(selected.value)
const label = (it) => (it.kind === 'sent' ? t(it.s.status === 'running' ? 'cal.waiting' : 'cal.sent') : t(it.s.status === 'rejected' ? 'status.rejected' : 'cal.approved'))
const dayText = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`

const dayItems = computed(() => byDay.value.get(dayKey(selected.value))?.filter((i) => i.kind === 'sent') ?? [])
const upcoming = computed(() => {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 8)
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  return list.value.filter((s) => s.status === 'running' && new Date(s.created_at) >= from && new Date(s.created_at) < end)
})
const detail = (s) => [shortName(s.app), s.status === 'running' ? t('cal.waitFor', { step: stepOf(s)?.name }) : whereIs(s), keyField(s)?.value].filter(Boolean).join(' • ')
const LEGEND = ['tam_ung', 'nghi_phep', 'mua_thiet_bi', 'thanh_toan', 'sua_chua']
</script>

<template>
  <h1 class="page-title">{{ t('cal.title') }}</h1>

  <div class="mt-5 flex flex-wrap items-center gap-2.5">
    <div class="flex gap-0.5 rounded-[9px] bg-hover p-[3px]" role="tablist">
      <button
v-for="k in ['week', 'month']" :key="k" type="button" role="tab" :aria-selected="view === k"
        class="h-[26px] rounded-[7px] px-3 text-[13px]" :class="view === k ? 'bg-surface text-ink ring-1 ring-line' : 'text-pencil hover:text-ink'" @click="view = k">
{{ t(`cal.${k}`) }}
</button>
    </div>
    <button class="btn-outline h-9 text-[13px]" @click="goToday">{{ t('cal.today') }}</button>
    <div class="ml-auto flex flex-wrap items-center gap-2">
      <span v-for="k in LEGEND" :key="k" class="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] text-ink">
        <span class="size-1.5 rounded-full" :class="DOT[k] ?? 'bg-zinc-400'" aria-hidden="true" />{{ shortName({ key: k, name: k }) }}
      </span>
      <RouterLink to="/gui" class="btn-cta h-8"><Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('cal.create') }}</RouterLink>
    </div>
  </div>

  <div class="mt-4 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_330px]">
    <section class="card px-[30px] pb-[30px] pt-[26px] shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      <div class="mb-5 flex items-center">
        <h2 class="text-[32px] font-bold leading-tight tracking-[-0.03em] capitalize">{{ month }} <span class="font-light text-pencil">{{ cursor.getFullYear() }}</span></h2>
        <div class="ml-auto flex gap-3.5 text-pencil">
          <button class="hover:text-ink" :aria-label="t('cal.prev')" @click="shift(-1)"><ChevronLeft :size="18" aria-hidden="true" /></button>
          <button class="hover:text-ink" :aria-label="t('cal.next')" @click="shift(1)"><ChevronRight :size="18" aria-hidden="true" /></button>
        </div>
      </div>
      <div class="grid grid-cols-7 gap-x-1">
        <div v-for="w in weekdays" :key="w" class="px-2 text-[12.5px] text-pencil">{{ w }}</div>
      </div>
      <div class="mt-2.5 grid grid-cols-7 gap-x-1">
        <button
v-for="c in shown" :key="c.date.toISOString()" type="button" class="min-h-[120px] flex flex-col items-stretch justify-start rounded-xl p-1 text-left"
          :class="isSelected(c.date) ? 'bg-emerald-500/10' : ''" @click="selected = c.date">
          <span class="self-start pl-1 text-base font-light" :class="isToday(c.date) ? 'inline-grid size-[26px] place-items-center rounded-full bg-zinc-900 pl-0 text-sm font-semibold text-white dark:bg-white dark:text-zinc-950' : c.inMonth ? 'text-ink' : 'text-zinc-300 dark:text-zinc-600'">{{ c.date.getDate() }}</span>
          <RouterLink
v-for="(it, i) in c.items.slice(0, 3)" :key="i" :to="`/ho-so/${it.s.id}`" class="tag mt-[3px] block !h-auto min-h-8 whitespace-normal !rounded px-1.5 py-[3px] text-[11.5px] leading-tight !border-0"
            :class="it.kind === 'finished' && it.s.status === 'rejected' ? 'late' : TAG[it.s.app.key] ?? 'tag-zinc'" @click.stop>{{ shortName(it.s.app) }} #{{ it.s.no }} • {{ label(it) }}</RouterLink>
          <span v-if="c.items.length > 3" class="mt-[3px] block text-[11px] text-pencil">+{{ c.items.length - 3 }}</span>
        </button>
      </div>
    </section>

    <aside class="card">
      <div class="px-5 py-4">
        <h2 class="text-sm font-semibold">{{ t('cal.dayEvents', { d: dayText(selected) }) }}</h2>
        <div v-for="it in dayItems" :key="it.s.id" class="card mt-3 flex gap-2.5 p-3 shadow-none">
          <div class="min-w-0">
            <p class="font-medium leading-snug">{{ it.s.app.name }} #{{ it.s.no }}</p>
            <p class="mt-1.5 text-xs leading-snug text-pencil">{{ detail(it.s) }}</p>
          </div>
          <RouterLink :to="`/ho-so/${it.s.id}`" class="btn-outline mt-2.5 shrink-0 self-start text-xs">{{ t('cal.open') }}</RouterLink>
        </div>
      </div>
      <div class="border-t border-line px-5 pb-6 pt-4">
        <h2 class="text-sm font-semibold">{{ t('cal.upcoming') }}</h2>
        <div v-if="!upcoming.length" class="mt-5 text-center text-pencil">
          <CalendarIcon :size="18" class="mx-auto mb-2" aria-hidden="true" />{{ t('cal.none') }}
        </div>
        <RouterLink v-for="s in upcoming" :key="s.id" :to="`/ho-so/${s.id}`" class="mt-3 block text-sm hover:underline">{{ s.app.name }} #{{ s.no }}</RouterLink>
      </div>
    </aside>
  </div>
</template>
