<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bàn làm việc, ba tầng: bốn thẻ chỉ số; biểu đồ nhịp độ xử lý trong tuần cạnh hoạt động gần đây; rồi hai tab (cần phê duyệt, hồ sơ của tôi) cùng tìm, lọc, tạo hồ sơ và danh sách thẻ mảnh hoặc bảng trạng thái.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ArrowUpRight, Funnel, Plus, Search } from 'lucide-vue-next'
import { auth, gql, ago, initials, keyField, waitsOnMe, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
import Menu from '../components/Menu.vue'
import { t } from '../i18n.js'
import { MESSAGES } from '../messages.js'
import { TAG } from '../appTag.js'
import { readyToPromote } from '../autonomy.js'
import { hoursWaiting, isOverdue } from '../hints.js'
import { WAIT_LIMIT_HOURS } from '../maturity.js'

const submissions = ref(null)
const apps = ref([])
const failed = ref('')
let timer

async function load() {
  try {
    const data = await gql(`{
      submission(order_by: {created_at: desc}, limit: 60) { ${SUBMISSION_FIELDS} }
      app(where: {status: {_eq: "published"}}, order_by: {name: asc}) { key name description category spec }
    }`)
    submissions.value = data.submission
    apps.value = data.app
    failed.value = ''
  } catch (err) {
    failed.value = err.message
  }
}
// shortcut: hỏi lại máy chủ mỗi 3 giây thay cho GraphQL subscription, vì trình duyệt không gửi được
// header Authorization khi mở WebSocket qua gateway; chuyển sang subscription khi gateway nhận token qua giao thức con.
const ready = ref([])
async function loadReady() {
  if (auth.role !== 'director') return
  try {
    const d = await gql(`{ app(where: {status: {_eq: "published"}}) { key spec } step_autonomy { app_key step_key level }
      ai_opinion(order_by: {id: desc}, limit: 400) { step_key level matched sample submission { app_key } } }`)
    ready.value = readyToPromote(d.app, d.step_autonomy, d.ai_opinion)
  } catch { ready.value = [] } // banner phụ: lỗi thì thôi, không ảnh hưởng việc chính
}
onMounted(() => { load(); loadReady(); timer = live(load) })
onUnmounted(() => timer?.())

// Tên ngắn theo khóa quy trình; quy trình khác hiện tên đầy đủ.
const quickName = (a) => (`home.quick.${a.key}` in MESSAGES.vi ? t(`home.quick.${a.key}`) : a.name)
const ORDER = ['nghi_phep', 'tam_ung', 'sua_chua', 'thanh_toan', 'mua_thiet_bi']
const order = (a) => { const i = ORDER.indexOf(a.key); return i < 0 ? 99 : i }
const sortedApps = computed(() => [...apps.value].sort((a, b) => order(a) - order(b)))
const createItems = computed(() => sortedApps.value.map((a) => ({ key: a.key, label: quickName(a), to: `/gui/${a.key}` })))
const typeItems = computed(() => [{ key: 'all', label: t('home.filter.all') }, ...sortedApps.value.map((a) => ({ key: a.key, label: quickName(a) }))])

const all = computed(() => submissions.value ?? [])
const waiting = computed(() => all.value.filter(waitsOnMe))
const mine = computed(() => all.value.filter((s) => s.submitter_id === auth.userId))
const tab = ref(null) // null: tự chọn tab có việc
const current = computed(() => tab.value ?? (waiting.value.length ? 'waiting' : 'mine'))
const query = ref('')
const type = ref('all')
const when = (s) => Date.parse(s.created_at)
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  const has = (s) => [s.app.name, s.submitter_name, keyField(s)?.value].some((v) => String(v ?? '').toLowerCase().includes(q))
  return (current.value === 'waiting' ? waiting.value : mine.value).filter((s) => (type.value === 'all' || s.app.key === type.value) && (!q || has(s))).sort((a, b) => when(b) - when(a))
})

// Ba chỉ số tính trên mọi hồ sơ vai trò này được xem; hồ sơ xong tính theo tháng hiện tại.
const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
const openCount = computed(() => all.value.filter((s) => s.status === 'running').length)
const approvedMonth = computed(() => all.value.filter((s) => s.status === 'approved' && Date.parse(s.finished_at) >= monthStart).length)
const lateCount = computed(() => all.value.filter((s) => isOverdue(s)).length)
// Nhịp độ xử lý: số lượt duyệt, từ chối, hoàn thành theo từng ngày của tuần này (T2 đến CN).
const weekStart = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime() })()
const todayIndex = (new Date().getDay() + 6) % 7
const week = computed(() => {
  const days = Array(7).fill(0)
  for (const e of all.value.flatMap((s) => s.events)) {
    const i = Math.floor((Date.parse(e.created_at) - weekStart) / 864e5)
    if (i >= 0 && i < 7) days[i] += 1
  }
  return days
})
const weekMax = computed(() => Math.max(1, ...week.value))
const cards = computed(() => [['home.kpi.open', openCount.value], ['home.kpi.late', lateCount.value, true], ['home.kpi.approved', approvedMonth.value], ['home.filter.mine', mine.value.length]])
// Hoạt động gần đây: bốn hồ sơ vừa được duyệt hoặc từ chối.
const recent = computed(() => all.value.filter((s) => s.finished_at).sort((a, b) => Date.parse(b.finished_at) - Date.parse(a.finished_at)).slice(0, 4))
// Chỉ báo thời gian chỉ là chữ nhỏ, không khung: quá hạn kèm số ngày vượt ngưỡng.
const status = (s) => {
  if (s.status === 'approved') return { cls: 'text-emerald-600 dark:text-emerald-400', text: t('badge.done') }
  if (s.status === 'rejected') return { cls: 'text-rose-600/85 dark:text-rose-400/85', text: t('badge.refused') }
  if (isOverdue(s)) return { cls: 'text-rose-600/85 dark:text-rose-400/85', text: t('home.overdueDays', { n: Math.ceil((hoursWaiting(s) - WAIT_LIMIT_HOURS) / 24) }) }
  return { cls: 'text-pencil', text: t('badge.wait') }
}
</script>

<template>
  <p v-if="failed" class="mb-4 rounded-lg border border-seal/20 bg-seal-wash px-4 py-3 text-sm text-seal" role="alert">
    {{ t('home.failed', { err: failed }) }}
  </p>

  <div class="page-head">
    <h1 class="page-title">{{ t('nav.home') }}</h1>
    <Menu v-if="createItems.length" :items="createItems" trigger-class="btn-cta">
      <Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('home.create') }}
    </Menu>
  </div>

  <template v-if="submissions">
    <div class="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <div v-for="[label, value, late] in cards" :key="label" class="panel px-[18px] py-[18px]">
        <p class="flex items-center justify-between text-[12.5px] text-pencil">{{ t(label) }}<ArrowUpRight :size="14" :stroke-width="1.75" aria-hidden="true" /></p>
        <p class="mt-1 text-[28px] font-semibold leading-tight tabular-nums" :class="late && value ? 'text-rose-600 dark:text-rose-400' : ''">{{ value }}</p>
      </div>
    </div>

    <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr]">
      <section class="panel h-[262px] p-5">
        <h2 class="text-sm font-semibold">{{ t('home.rhythm') }}</h2>
        <div class="mt-1.5 flex h-[190px] items-end px-3">
          <div v-for="(n, i) in week" :key="i" class="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
            <span class="h-4 text-[11.5px] tabular-nums" :class="i === todayIndex ? 'font-semibold text-ink' : 'text-pencil'">{{ n || '' }}</span>
            <span class="w-[18px] rounded-[2px]" :class="i === todayIndex ? 'bg-zinc-900 dark:bg-emerald-400' : 'bg-zinc-200 dark:bg-white/10'" :style="{ height: `${Math.max(2, (n / weekMax) * 120)}px` }" />
            <span class="text-xs" :class="i === todayIndex ? 'font-semibold text-ink' : 'text-pencil'">{{ t(`home.day.${i}`) }}</span>
          </div>
        </div>
      </section>

      <section class="panel h-[262px] p-5">
        <h2 class="mb-1.5 text-sm font-semibold">{{ t('home.recent') }}</h2>
        <RouterLink v-for="(s, i) in recent" :key="s.id" :to="`/ho-so/${s.id}`" class="flex h-11 items-center gap-2.5 text-sm hover:underline" :class="i ? 'border-t border-line' : ''">
          <span class="size-1.5 shrink-0 rounded-full" :class="s.status === 'approved' ? 'bg-emerald-500' : 'bg-rose-500'" aria-hidden="true" />
          <span class="min-w-0 truncate">{{ s.app.name }} #{{ s.no }}</span>
          <span class="ml-auto shrink-0 text-[12.5px] text-pencil">{{ ago(s.finished_at) }}</span>
        </RouterLink>
      </section>
    </div>

    <p v-if="ready.length" class="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-pen/20 bg-pen-wash px-4 py-3 text-sm">
      <span>{{ t('ai.ready', { n: ready.length }) }}</span>
      <RouterLink to="/tro-ly" class="font-medium text-pen hover:underline">{{ t('ai.review') }}</RouterLink>
    </p>

    <section class="panel mt-4">
      <div class="flex flex-wrap items-center gap-3.5 px-5 pb-2 pt-3.5">
        <h2 class="text-sm font-semibold">{{ t('home.sec.table') }}</h2>
        <div class="flex gap-0.5 rounded-[9px] bg-zinc-100 p-[3px] dark:bg-white/5" role="tablist">
          <button
v-for="k in ['waiting', 'mine']" :key="k" type="button" role="tab" :aria-selected="current === k"
            class="h-[26px] rounded-[7px] px-3 text-[13px] transition-colors"
            :class="current === k ? 'bg-surface text-ink ring-1 ring-line' : 'text-pencil hover:text-ink'" @click="tab = k">
{{ t(k === 'waiting' ? 'home.sec.approve' : 'home.filter.mine') }} ({{ (k === 'waiting' ? waiting : mine).length }})
</button>
        </div>
        <div class="ml-auto flex items-center gap-2">
          <label class="relative">
            <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
            <input v-model="query" type="search" class="search" :placeholder="t('home.search')" :aria-label="t('home.search')">
          </label>
          <Menu :items="typeItems" :selected="type" trigger-class="btn-outline" @select="type = $event"><Funnel :size="14" :stroke-width="1.6" aria-hidden="true" />{{ t('home.filter') }}</Menu>
        </div>
      </div>
      <table class="w-full border-collapse text-[13.5px]">
        <thead>
          <tr class="text-left text-[12.5px] text-pencil">
            <th class="w-[28%] px-5 py-2.5 font-normal">{{ t('home.col.file') }}</th>
            <th class="w-[16%] px-5 py-2.5 font-normal">{{ t('home.col.sender') }}</th>
            <th class="px-5 py-2.5 font-normal">{{ t('home.col.detail') }}</th>
            <th class="px-5 py-2.5 font-normal">{{ t('home.col.status') }}</th>
            <th class="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in shown" :key="s.id" class="h-[53px] border-t border-line">
            <td class="px-5 whitespace-nowrap">
              <RouterLink :to="`/ho-so/${s.id}`" class="font-medium hover:underline">{{ s.app.name }} #{{ s.no }}</RouterLink>
              <span class="tag ml-1.5" :class="TAG[s.app.key] ?? 'tag-zinc'">{{ quickName(s.app) }}</span>
            </td>
            <td class="px-5 whitespace-nowrap">
              <span class="inline-grid size-[22px] place-items-center rounded-full bg-hover text-[9.5px] font-semibold text-pencil" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
              <span class="ml-1 text-pencil">{{ s.submitter_name }}</span>
            </td>
            <td class="px-5 whitespace-nowrap text-pencil">{{ keyField(s)?.value }}</td>
            <td class="px-5 whitespace-nowrap"><span :class="isOverdue(s) && s.status === 'running' ? 'late' : `text-xs ${status(s).cls}`">{{ status(s).text }}</span></td>
            <td class="px-5 text-right"><DecisionBar v-if="waitsOnMe(s)" compact :submission="s" @done="load" /></td>
          </tr>
        </tbody>
      </table>
    </section>
  </template>
  <p v-else-if="!failed" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
</template>
