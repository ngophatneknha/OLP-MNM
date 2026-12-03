<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bàn làm việc, ba tầng: bốn thẻ chỉ số; biểu đồ nhịp độ xử lý trong tuần cạnh hoạt động gần đây; rồi hai tab (cần phê duyệt, hồ sơ của tôi) cùng tìm, lọc, tạo hồ sơ và danh sách thẻ mảnh hoặc bảng trạng thái.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ArrowUpRight, ChevronDown, Columns3, LayoutList, ListFilter, Plus, Search } from 'lucide-vue-next'
import { auth, gql, ago, initials, keyField, stepOf, waitsOnMe, suggestion, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
import Menu from '../components/Menu.vue'
import { t } from '../i18n.js'
import { MESSAGES } from '../messages.js'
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
const view = ref('list')
const query = ref('')
const type = ref('all')
const when = (s) => Date.parse(s.created_at)
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  const has = (s) => [s.app.name, s.submitter_name, keyField(s)?.value].some((v) => String(v ?? '').toLowerCase().includes(q))
  return (current.value === 'waiting' ? waiting.value : mine.value).filter((s) => (type.value === 'all' || s.app.key === type.value) && (!q || has(s))).sort((a, b) => when(b) - when(a))
})
// Bảng trạng thái: hồ sơ xong; đang ở bước việc thường; còn lại là chờ duyệt.
const laneOf = (s) => (s.status !== 'running' ? 'done' : stepOf(s)?.type === 'task' ? 'work' : 'wait')
const lanes = computed(() => ['wait', 'work', 'done'].map((key) => ({ key, items: shown.value.filter((s) => laneOf(s) === key) })))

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
const weekTotal = computed(() => week.value.reduce((a, b) => a + b, 0))
const weekMax = computed(() => Math.max(1, ...week.value))
const cards = computed(() => [['home.kpi.open', openCount.value], ['home.kpi.approved', approvedMonth.value], ['home.kpi.late', lateCount.value, true], ['home.filter.mine', mine.value.length]])
// Hoạt động gần đây: bốn hồ sơ vừa được duyệt hoặc từ chối.
const recent = computed(() => all.value.filter((s) => s.finished_at).sort((a, b) => Date.parse(b.finished_at) - Date.parse(a.finished_at)).slice(0, 4))
// Chỉ báo thời gian chỉ là chữ nhỏ, không khung: quá hạn kèm số ngày vượt ngưỡng.
const status = (s) => {
  if (s.status === 'approved') return { cls: 'text-emerald-600 dark:text-emerald-400', text: t('badge.done') }
  if (s.status === 'rejected') return { cls: 'text-rose-600/85 dark:text-rose-400/85', text: t('badge.refused') }
  if (isOverdue(s)) return { cls: 'text-rose-600/85 dark:text-rose-400/85', text: t('home.overdueDays', { n: Math.ceil((hoursWaiting(s) - WAIT_LIMIT_HOURS) / 24) }) }
  return { cls: 'text-pencil', text: t('badge.wait') }
}
const OUTLINE = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink hover:bg-hover'
</script>

<template>
  <p v-if="failed" class="mb-4 rounded-lg border border-seal/20 bg-seal-wash px-4 py-3 text-sm text-seal" role="alert">
    {{ t('home.failed', { err: failed }) }}
  </p>

  <h1 class="page-title">{{ t('nav.home') }}</h1>

  <template v-if="submissions">
    <!-- Tầng 1: bốn thẻ chỉ số. -->
    <div class="mt-5 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
      <div v-for="[label, value, late] in cards" :key="label" class="panel p-4">
        <p class="flex items-center justify-between text-xs text-pencil">{{ t(label) }}<ArrowUpRight :size="14" :stroke-width="1.75" aria-hidden="true" /></p>
        <p class="mt-2 text-2xl font-semibold tabular-nums" :class="late && value ? 'text-rose-600/85 dark:text-rose-400/85' : ''">{{ value }}</p>
      </div>
    </div>

    <!-- Tầng 2: nhịp độ xử lý trong tuần và hoạt động gần đây. -->
    <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_1fr]">
      <section class="panel p-5">
        <div class="flex h-8 items-center justify-between">
          <h2 class="text-sm font-semibold">{{ t('home.overview') }}</h2>
          <span class="text-2xl font-semibold tabular-nums">{{ weekTotal }}</span>
        </div>
        <div class="mt-4 flex h-36 items-end gap-3">
          <div v-for="(n, i) in week" :key="i" class="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
            <span class="text-[11px] tabular-nums text-pencil">{{ n || '' }}</span>
            <span class="w-full max-w-9 rounded-t-md" :class="i === todayIndex ? 'bg-zinc-900 dark:bg-emerald-400' : 'bg-zinc-200 dark:bg-white/10'" :style="{ height: `${Math.max(3, (n / weekMax) * 100)}%` }" />
            <span class="text-[11px]" :class="i === todayIndex ? 'font-medium text-ink' : 'text-pencil'">{{ t(`home.day.${i}`) }}</span>
          </div>
        </div>
      </section>

      <section class="panel p-5">
        <h2 class="flex h-8 items-center text-sm font-semibold">{{ t('home.recent') }}</h2>
        <ul class="mt-1 space-y-3">
          <li v-for="s in recent" :key="s.id" class="flex items-start gap-3">
            <span class="mt-1.5 size-1.5 shrink-0 rounded-full" :class="s.status === 'approved' ? 'bg-emerald-500' : 'bg-rose-500'" aria-hidden="true" />
            <RouterLink :to="`/ho-so/${s.id}`" class="min-w-0 leading-tight hover:underline">
              <span class="block truncate text-sm">{{ s.app.name }} #{{ s.no }}</span>
              <span class="block text-xs text-pencil">{{ status(s).text }} • {{ ago(s.finished_at) }}</span>
            </RouterLink>
          </li>
        </ul>
      </section>
    </div>

    <!-- Tầng 3: việc cần xử lý và hồ sơ của tôi. -->
    <p v-if="ready.length" class="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-pen/20 bg-pen-wash px-4 py-3 text-sm">
      <span>{{ t('ai.ready', { n: ready.length }) }}</span>
      <RouterLink to="/tro-ly" class="font-medium text-pen hover:underline">{{ t('ai.review') }}</RouterLink>
    </p>

    <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex gap-1 rounded-lg bg-hover p-0.5" role="tablist">
        <button
v-for="k in ['waiting', 'mine']" :key="k" type="button" role="tab" :aria-selected="current === k"
          class="h-7 rounded-md px-3 text-xs font-medium transition-colors"
          :class="current === k ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0_/_0.06)]' : 'text-pencil hover:text-ink'" @click="tab = k">
{{ t(k === 'waiting' ? 'home.sec.approve' : 'home.filter.mine') }} ({{ (k === 'waiting' ? waiting : mine).length }})
</button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative">
          <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
          <input v-model="query" type="search" class="h-8 w-44 rounded-lg border border-line bg-surface pl-8 pr-2.5 text-xs outline-none focus:border-edge" :placeholder="t('home.search')" :aria-label="t('home.search')">
        </label>
        <Menu :items="typeItems" :selected="type" :trigger-class="OUTLINE" @select="type = $event"><ListFilter :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('home.filter') }}</Menu>
        <div class="flex gap-0.5 rounded-lg bg-hover p-0.5">
          <button
v-for="[v, icon] in [['list', LayoutList], ['board', Columns3]]" :key="v" type="button" :aria-label="t(`home.view.${v}`)" :aria-pressed="view === v"
            class="grid size-7 place-items-center rounded-md transition-colors" :class="view === v ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0_/_0.06)]' : 'text-pencil hover:text-ink'" @click="view = v">
            <component :is="icon" :size="14" :stroke-width="1.75" aria-hidden="true" />
          </button>
        </div>
        <Menu v-if="createItems.length" :items="createItems" trigger-class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
          <Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('home.create') }}<ChevronDown :size="14" :stroke-width="2" aria-hidden="true" />
        </Menu>
      </div>
    </div>

    <!-- Danh sách thẻ mảnh: người gửi và tiêu đề bên trái, thời gian và thao tác bên phải. -->
    <ul v-if="view === 'list'" class="mt-4 flex flex-col gap-2.5">
      <li v-for="s in shown" :key="s.id" class="card flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3">
        <span class="grid size-8 shrink-0 place-items-center rounded-full bg-hover text-xs font-semibold text-pencil" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
        <RouterLink :to="`/ho-so/${s.id}`" class="min-w-0 flex-1 basis-48 leading-tight hover:underline">
          <span class="block truncate text-sm font-medium">{{ s.app.name }} #{{ s.no }}</span>
          <span class="block truncate text-xs text-pencil">{{ s.submitter_name }} • {{ keyField(s)?.value }}</span>
        </RouterLink>
        <span class="text-xs" :class="status(s).cls">{{ status(s).text }}</span>
        <DecisionBar v-if="waitsOnMe(s)" compact :submission="s" @done="load" />
        <p v-if="suggestion(s)" class="w-full pl-12 text-xs text-pencil">{{ t('home.suggests') }} <strong class="font-medium text-ink">{{ t(suggestion(s).decision === 'approve' ? 'act.approve' : 'act.reject') }}</strong>: {{ suggestion(s).reason }}</p>
      </li>
    </ul>

    <!-- Bảng trạng thái: cột không khung, thẻ trắng cách nhau gap-3. -->
    <div v-else class="mt-4 grid gap-6 md:grid-cols-3">
      <section v-for="lane in lanes" :key="lane.key" class="min-w-0">
        <h2 class="flex items-center gap-2 text-xs font-semibold">{{ t(`home.lane.${lane.key}`) }}<span class="rounded-full bg-hover px-1.5 text-[11px] font-medium text-pencil tabular-nums">{{ lane.items.length }}</span></h2>
        <ul class="mt-3 flex flex-col gap-3">
          <li v-for="s in lane.items" :key="s.id" class="card p-3.5">
            <RouterLink :to="`/ho-so/${s.id}`" class="block leading-tight hover:underline">
              <span class="block truncate text-sm font-medium">{{ s.app.name }} #{{ s.no }}</span>
              <span class="mt-0.5 block truncate text-xs text-pencil">{{ s.submitter_name }} • {{ keyField(s)?.value }}</span>
            </RouterLink>
            <div class="mt-3 flex items-center justify-between gap-2">
              <span class="text-xs" :class="status(s).cls">{{ status(s).text }}</span>
              <DecisionBar v-if="waitsOnMe(s)" compact :submission="s" @done="load" />
            </div>
          </li>
        </ul>
      </section>
    </div>
  </template>
  <p v-else-if="!failed" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
</template>
