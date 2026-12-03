<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bàn làm việc: dải ba chỉ số mở, bên dưới hai cột: danh sách phẳng (việc chờ tôi, hồ sơ tôi gửi) và lưới Tạo nhanh.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Banknote, CalendarDays, CircleAlert, CircleCheck, CreditCard, FileText, Hourglass, Plus, ShoppingCart, Wrench } from 'lucide-vue-next'
import { auth, gql, ago, initials, keyField, waitsOnMe, suggestion, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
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

const waiting = computed(() => (submissions.value ?? []).filter(waitsOnMe))
const mine = computed(() => (submissions.value ?? []).filter((s) => s.submitter_id === auth.userId))
// Lưới Tạo nhanh: biểu tượng và thứ tự theo khóa quy trình; quy trình khác hiện cuối với tên đầy đủ.
const QUICK = { nghi_phep: CalendarDays, tam_ung: Banknote, sua_chua: Wrench, thanh_toan: CreditCard, mua_thiet_bi: ShoppingCart }
const order = (a) => { const i = Object.keys(QUICK).indexOf(a.key); return i < 0 ? 99 : i }
const quick = computed(() => [...apps.value].sort((a, b) => order(a) - order(b)))
const TILE = 'panel flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-line p-3 text-center text-sm transition-colors hover:bg-hover'
const quickName = (a) => (`home.quick.${a.key}` in MESSAGES.vi ? t(`home.quick.${a.key}`) : a.name)

// Ba chỉ số tính trên mọi hồ sơ vai trò này được xem; hồ sơ xong tính theo tháng hiện tại.
const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
const openCount = computed(() => (submissions.value ?? []).filter((s) => s.status === 'running').length)
const approvedMonth = computed(() => (submissions.value ?? []).filter((s) => s.status === 'approved' && Date.parse(s.finished_at) >= monthStart).length)
const lateCount = computed(() => (submissions.value ?? []).filter((s) => isOverdue(s)).length)
const kpis = computed(() => [
  { label: 'home.kpi.open', icon: Hourglass, value: openCount.value, accent: true },
  { label: 'home.kpi.approved', icon: CircleCheck, value: approvedMonth.value },
  { label: 'home.kpi.late', icon: CircleAlert, value: lateCount.value, late: true },
])
// Trạng thái là nhãn nền mờ: quá hạn kèm số ngày vượt ngưỡng.
const ROSE = 'border-rose-500/15 bg-rose-500/[0.08] text-rose-600 dark:text-rose-400'
const status = (s) => {
  if (s.status === 'approved') return { cls: 'border-emerald-500/15 bg-emerald-500/[0.08] text-emerald-600 dark:text-emerald-400', text: t('badge.done') }
  if (s.status === 'rejected') return { cls: ROSE, text: t('badge.refused') }
  if (isOverdue(s)) return { cls: ROSE, text: t('home.overdueDays', { n: Math.ceil((hoursWaiting(s) - WAIT_LIMIT_HOURS) / 24) }) }
  return { cls: 'border-amber-500/15 bg-amber-500/[0.08] text-amber-600 dark:text-amber-400', text: t('badge.wait') }
}
</script>

<template>
  <h1 class="page-title">{{ t('nav.home') }}</h1>

  <p v-if="failed" class="mt-4 rounded-lg border border-seal/20 bg-seal-wash px-4 py-3 text-sm text-seal" role="alert">
    {{ t('home.failed', { err: failed }) }}
  </p>

  <template v-if="submissions">
    <!-- Ba thẻ chỉ số, mỗi thẻ một biểu tượng nét mảnh ở góc phải. -->
    <dl class="mt-6 grid grid-cols-3 gap-4">
      <div v-for="k in kpis" :key="k.label" class="panel relative px-5 py-4">
        <span v-if="k.accent" class="absolute inset-y-4 left-0 w-0.5 rounded-full bg-emerald-500" aria-hidden="true" />
        <dt class="flex items-center justify-between text-xs text-pencil">{{ t(k.label) }}<component :is="k.icon" :size="16" :stroke-width="1.5" class="text-zinc-400" aria-hidden="true" /></dt>
        <dd class="mt-1 text-3xl font-semibold tracking-tight tabular-nums" :class="{ 'text-rose-600 dark:text-rose-400': k.late && k.value }">{{ k.value }}</dd>
      </div>
    </dl>

    <p v-if="ready.length" class="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-pen/20 bg-pen-wash px-4 py-3 text-sm">
      <span>{{ t('ai.ready', { n: ready.length }) }}</span>
      <RouterLink to="/tro-ly" class="font-medium text-pen hover:underline">{{ t('ai.review') }}</RouterLink>
    </p>

    <div class="mt-6 grid gap-10 lg:grid-cols-[minmax(0,68fr)_minmax(0,32fr)]">
      <!-- Cột chính: danh sách phẳng, mỗi hồ sơ một hàng. -->
      <div class="min-w-0 space-y-8">
        <section v-for="list in [{ title: 'home.sec.approve', items: waiting }, { title: 'home.sec.mine', items: mine }]" v-show="list.items.length" :key="list.title">
          <h2 class="text-sm font-semibold">{{ t(list.title) }}</h2>
          <ul class="panel mt-2 divide-y divide-line">
            <li v-for="s in list.items" :key="s.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 md:grid md:grid-cols-[minmax(0,1fr)_11rem_9rem_7.5rem]">
              <div class="flex min-w-0 flex-1 items-center gap-3 max-md:basis-full">
                <span class="grid size-7 shrink-0 place-items-center rounded-full bg-hover text-[11px] font-semibold text-pencil" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
                <RouterLink :to="`/ho-so/${s.id}`" class="min-w-0 leading-tight hover:underline">
                  <span class="block truncate text-sm font-medium">{{ s.app.name }}</span>
                  <span class="block truncate text-xs text-pencil">{{ s.submitter_name }}</span>
                </RouterLink>
              </div>
              <span class="min-w-0 text-right leading-tight tabular-nums max-md:flex-1 max-md:text-left">
                <span class="block truncate text-sm font-medium text-ink">{{ keyField(s)?.value }}</span>
                <span class="block text-xs text-pencil">{{ s.status === 'running' ? formatHours(hoursWaiting(s)) : ago(s.finished_at) }}</span>
              </span>
              <span class="justify-self-start rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap" :class="status(s).cls">{{ status(s).text }}</span>
              <DecisionBar v-if="waitsOnMe(s)" compact class="max-md:ml-auto" :submission="s" @done="load" />
              <span v-else class="hidden md:block" aria-hidden="true" />
              <p v-if="suggestion(s)" class="w-full pl-10 text-xs text-pencil md:col-span-4">{{ t('home.suggests') }} <strong class="font-medium text-ink">{{ t(suggestion(s).decision === 'approve' ? 'act.approve' : 'act.reject') }}</strong>: {{ suggestion(s).reason }}</p>
            </li>
          </ul>
        </section>
      </div>

      <!-- Cột phụ: lưới Tạo nhanh, mỗi ô một biểu tượng nét mảnh và tên ngắn. -->
      <section v-if="apps.length" class="min-w-0">
        <h2 class="text-sm font-semibold">{{ t('home.quick') }}</h2>
        <div class="mt-2 grid grid-cols-2 gap-2.5">
          <RouterLink
            v-for="app in quick" :key="app.key" :to="`/gui/${app.key}`" :class="TILE">
            <component :is="QUICK[app.key] ?? FileText" :size="20" :stroke-width="1.5" class="text-pencil" aria-hidden="true" />
            {{ quickName(app) }}
          </RouterLink>
          <RouterLink to="/gui" :class="TILE">
            <Plus :size="20" :stroke-width="1.5" class="text-pencil" aria-hidden="true" />
            {{ t('home.quick.more') }}
          </RouterLink>
        </div>
      </section>
    </div>
  </template>
  <p v-else-if="!failed" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
</template>
