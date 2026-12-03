<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bàn làm việc: tiêu đề, dải chỉ số ngang, thanh công cụ (chế độ xem, tìm, lọc, sắp xếp, tạo hồ sơ), rồi bảng hồ sơ hoặc bảng trạng thái.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ArrowUpDown, ChevronDown, ListFilter, Plus, Search } from 'lucide-vue-next'
import { auth, gql, ago, initials, keyField, stepOf, waitsOnMe, suggestion, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
import Menu from '../components/Menu.vue'
import { t } from '../i18n.js'
import { MESSAGES } from '../messages.js'
import { readyToPromote } from '../autonomy.js'
import { hoursWaiting, isOverdue } from '../hints.js'
import { formatHours } from '../metrics.js'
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

// Tên ngắn và màu nhãn theo khóa quy trình; quy trình khác hiện tên đầy đủ với nhãn xám.
const ZINC = 'bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-300'
const TAGS = {
  nghi_phep: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400',
  tam_ung: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400',
  sua_chua: ZINC,
  thanh_toan: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400',
  mua_thiet_bi: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400',
}
const tagClass = (app) => TAGS[app.key] ?? ZINC
const quickName = (a) => (`home.quick.${a.key}` in MESSAGES.vi ? t(`home.quick.${a.key}`) : a.name)
const order = (a) => { const i = Object.keys(TAGS).indexOf(a.key); return i < 0 ? 99 : i }
const createItems = computed(() => [...apps.value].sort((a, b) => order(a) - order(b)).map((a) => ({ key: a.key, label: quickName(a), to: `/gui/${a.key}` })))

const view = ref('list')
const query = ref('')
const filter = ref('all')
const sortBy = ref('waiting')
const filterItems = computed(() => ['all', 'waiting', 'mine'].map((k) => ({ key: k, label: t(`home.filter.${k}`) })))
const sortItems = computed(() => ['waiting', 'new', 'old'].map((k) => ({ key: k, label: t(`home.sort.${k}`) })))
const FILTERS = { all: () => true, waiting: waitsOnMe, mine: (s) => s.submitter_id === auth.userId }
const when = (s) => Date.parse(s.created_at)
const SORTS = { waiting: (a, b) => Number(!waitsOnMe(a)) - Number(!waitsOnMe(b)) || when(b) - when(a), new: (a, b) => when(b) - when(a), old: (a, b) => when(a) - when(b) }
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  const has = (s) => [s.app.name, quickName(s.app), s.submitter_name, keyField(s)?.value].some((v) => String(v ?? '').toLowerCase().includes(q))
  return (submissions.value ?? []).filter(FILTERS[filter.value]).filter((s) => !q || has(s)).sort(SORTS[sortBy.value])
})
// Bảng trạng thái: hồ sơ xong; đang ở bước việc thường; còn lại là chờ duyệt.
const laneOf = (s) => (s.status !== 'running' ? 'done' : stepOf(s)?.type === 'task' ? 'work' : 'wait')
const lanes = computed(() => ['wait', 'work', 'done'].map((key) => ({ key, items: shown.value.filter((s) => laneOf(s) === key) })))

// Ba chỉ số tính trên mọi hồ sơ vai trò này được xem; hồ sơ xong tính theo tháng hiện tại.
const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
const openCount = computed(() => (submissions.value ?? []).filter((s) => s.status === 'running').length)
const approvedMonth = computed(() => (submissions.value ?? []).filter((s) => s.status === 'approved' && Date.parse(s.finished_at) >= monthStart).length)
const lateCount = computed(() => (submissions.value ?? []).filter((s) => isOverdue(s)).length)
const progress = computed(() => Math.round((approvedMonth.value / Math.max(1, approvedMonth.value + openCount.value)) * 100))
// Trạng thái chỉ là chữ nhỏ, không nền: quá hạn kèm số ngày vượt ngưỡng.
const status = (s) => {
  if (s.status === 'approved') return { cls: 'text-emerald-600 dark:text-emerald-400', text: t('badge.done') }
  if (s.status === 'rejected') return { cls: 'text-rose-500', text: t('badge.refused') }
  if (isOverdue(s)) return { cls: 'text-rose-500', text: t('home.overdueDays', { n: Math.ceil((hoursWaiting(s) - WAIT_LIMIT_HOURS) / 24) }) }
  return { cls: 'text-pencil', text: t('badge.wait') }
}
const since = (s) => (s.status === 'running' ? formatHours(hoursWaiting(s)) : ago(s.finished_at))
const COLS = 'md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.2fr)_9rem_8rem]'
const OUTLINE = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink hover:bg-hover'
</script>

<template>
  <h1 class="page-title !text-2xl">{{ t('nav.home') }}</h1>

  <p v-if="failed" class="mt-4 rounded-lg border border-seal/20 bg-seal-wash px-4 py-3 text-sm text-seal" role="alert">
    {{ t('home.failed', { err: failed }) }}
  </p>

  <template v-if="submissions">
    <!-- Dải chỉ số ngang kèm thanh tiến độ: đã duyệt trên tổng số đã duyệt và đang mở. -->
    <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-pencil">
      <span>{{ t('home.kpi.open') }}: <strong class="font-semibold text-ink tabular-nums">{{ openCount }}</strong></span>
      <span aria-hidden="true">•</span>
      <span>{{ t('home.kpi.approved') }}: <strong class="font-semibold text-ink tabular-nums">{{ approvedMonth }}</strong></span>
      <span aria-hidden="true">•</span>
      <span>{{ t('home.kpi.late') }}: <strong class="font-semibold tabular-nums" :class="lateCount ? 'text-rose-500' : 'text-ink'">{{ lateCount }}</strong></span>
      <span class="ml-1 h-1.5 w-24 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10" role="progressbar" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100">
        <span class="block h-full rounded-full bg-emerald-500" :style="{ width: `${progress}%` }" />
      </span>
    </p>

    <p v-if="ready.length" class="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-pen/20 bg-pen-wash px-4 py-3 text-sm">
      <span>{{ t('ai.ready', { n: ready.length }) }}</span>
      <RouterLink to="/tro-ly" class="font-medium text-pen hover:underline">{{ t('ai.review') }}</RouterLink>
    </p>

    <!-- Thanh công cụ một hàng. -->
    <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
      <div class="flex gap-1 rounded-lg bg-hover p-0.5" role="tablist">
        <button
v-for="v in ['list', 'board']" :key="v" type="button" role="tab" :aria-selected="view === v"
          class="h-7 rounded-md px-3 text-xs font-medium transition-colors"
          :class="view === v ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0_/_0.06)]' : 'text-pencil hover:text-ink'" @click="view = v">
{{ t(`home.view.${v}`) }}
</button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative">
          <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
          <input v-model="query" type="search" class="h-8 w-48 rounded-lg border border-line bg-surface pl-8 pr-2.5 text-xs outline-none focus:border-edge" :placeholder="t('home.search')" :aria-label="t('home.search')">
        </label>
        <Menu :items="filterItems" :selected="filter" :trigger-class="OUTLINE" @select="filter = $event"><ListFilter :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('home.filter') }}</Menu>
        <Menu :items="sortItems" :selected="sortBy" :trigger-class="OUTLINE" @select="sortBy = $event"><ArrowUpDown :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('home.sort') }}</Menu>
        <Menu v-if="createItems.length" :items="createItems" trigger-class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
          <Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('home.create') }}<ChevronDown :size="14" :stroke-width="2" aria-hidden="true" />
        </Menu>
      </div>
    </div>

    <!-- Chế độ Danh sách: bảng có hàng tiêu đề cột. -->
    <div v-if="view === 'list'" class="panel mt-4">
      <div class="hidden gap-4 border-b border-line px-5 py-2.5 text-xs font-medium text-pencil" :class="COLS">
        <span>{{ t('home.col.type') }}</span><span>{{ t('home.col.sender') }}</span><span>{{ t('home.col.value') }}</span><span>{{ t('home.col.due') }}</span><span class="text-right">{{ t('home.col.action') }}</span>
      </div>
      <ul class="divide-y divide-line">
        <li v-for="s in shown" :key="s.id" class="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3" :class="COLS">
          <RouterLink :to="`/ho-so/${s.id}`" class="flex min-w-0 items-center gap-2 max-md:basis-full">
            <span class="rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap" :class="tagClass(s.app)">{{ quickName(s.app) }}</span>
            <span class="text-xs text-pencil tabular-nums">#{{ s.no }}</span>
          </RouterLink>
          <span class="flex min-w-0 items-center gap-2">
            <span class="grid size-6 shrink-0 place-items-center rounded-full bg-hover text-[10px] font-semibold text-pencil" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
            <span class="truncate text-sm">{{ s.submitter_name }}</span>
          </span>
          <span class="min-w-0 truncate text-sm font-medium tabular-nums">{{ keyField(s)?.value }}</span>
          <span class="leading-tight">
            <span class="block text-xs font-medium" :class="status(s).cls">{{ status(s).text }}</span>
            <span class="block text-xs text-pencil tabular-nums">{{ since(s) }}</span>
          </span>
          <DecisionBar v-if="waitsOnMe(s)" compact class="max-md:ml-auto" :submission="s" @done="load" />
          <span v-else class="hidden md:block" aria-hidden="true" />
          <p v-if="suggestion(s)" class="w-full text-xs text-pencil md:col-span-5">{{ t('home.suggests') }} <strong class="font-medium text-ink">{{ t(suggestion(s).decision === 'approve' ? 'act.approve' : 'act.reject') }}</strong>: {{ suggestion(s).reason }}</p>
        </li>
      </ul>
    </div>

    <!-- Chế độ Bảng trạng thái: ba cột ngang, mỗi hồ sơ một thẻ. -->
    <div v-else class="mt-4 grid gap-4 md:grid-cols-3">
      <section v-for="lane in lanes" :key="lane.key" class="min-w-0 rounded-xl bg-hover p-2">
        <h2 class="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold">{{ t(`home.lane.${lane.key}`) }}<span class="font-normal text-pencil tabular-nums">{{ lane.items.length }}</span></h2>
        <ul class="mt-1 space-y-2">
          <li v-for="s in lane.items" :key="s.id" class="panel p-3">
            <RouterLink :to="`/ho-so/${s.id}`" class="flex items-center gap-2">
              <span class="rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap" :class="tagClass(s.app)">{{ quickName(s.app) }}</span>
              <span class="text-xs text-pencil tabular-nums">#{{ s.no }}</span>
            </RouterLink>
            <p class="mt-2 truncate text-sm font-medium tabular-nums">{{ keyField(s)?.value }}</p>
            <p class="mt-1 flex items-center gap-2 text-xs text-pencil">
              <span class="grid size-5 shrink-0 place-items-center rounded-full bg-hover text-[9px] font-semibold" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
              <span class="truncate">{{ s.submitter_name }}</span>
            </p>
            <div class="mt-3 flex items-center justify-between gap-2">
              <span class="text-xs font-medium" :class="status(s).cls">{{ status(s).text }}</span>
              <DecisionBar v-if="waitsOnMe(s)" compact :submission="s" @done="load" />
            </div>
          </li>
        </ul>
      </section>
    </div>
  </template>
  <p v-else-if="!failed" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
</template>
