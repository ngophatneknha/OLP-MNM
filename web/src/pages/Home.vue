<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bàn làm việc: dải ba chỉ số mở, bên dưới hai cột: danh sách phẳng (việc chờ tôi, hồ sơ tôi gửi) và lưới Tạo nhanh.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Banknote, CalendarDays, CreditCard, FileText, ShoppingCart, Wrench } from 'lucide-vue-next'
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
const quickName = (a) => (`home.quick.${a.key}` in MESSAGES.vi ? t(`home.quick.${a.key}`) : a.name)

// Ba chỉ số tính trên mọi hồ sơ vai trò này được xem; hồ sơ xong tính theo tháng hiện tại.
const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
const openCount = computed(() => (submissions.value ?? []).filter((s) => s.status === 'running').length)
const approvedMonth = computed(() => (submissions.value ?? []).filter((s) => s.status === 'approved' && Date.parse(s.finished_at) >= monthStart).length)
const lateCount = computed(() => (submissions.value ?? []).filter((s) => isOverdue(s)).length)
// Trạng thái chỉ là chữ màu, không nền: quá hạn kèm số ngày vượt ngưỡng.
const status = (s) => {
  if (s.status === 'approved') return { cls: 'text-done', text: t('badge.done') }
  if (s.status === 'rejected') return { cls: 'text-seal/80', text: t('badge.refused') }
  if (isOverdue(s)) return { cls: 'text-seal/80', text: t('home.overdueDays', { n: Math.ceil((hoursWaiting(s) - WAIT_LIMIT_HOURS) / 24) }) }
  return { cls: 'text-wait', text: t('badge.wait') }
}
</script>

<template>
  <h1 class="page-title">{{ t('nav.home') }}</h1>

  <p v-if="failed" class="mt-4 rounded-lg border border-seal/20 bg-seal-wash px-4 py-3 text-sm text-seal" role="alert">
    {{ t('home.failed', { err: failed }) }}
  </p>

  <template v-if="submissions">
    <!-- Ba chỉ số nằm thẳng trên nền, chỉ ngăn với phần dưới bằng một đường kẻ mảnh. -->
    <dl class="mt-6 grid grid-cols-3 gap-6 border-b border-line pb-6">
      <div><dt class="text-xs text-pencil">{{ t('home.kpi.open') }}</dt><dd class="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{{ openCount }}</dd></div>
      <div><dt class="text-xs text-pencil">{{ t('home.kpi.approved') }}</dt><dd class="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{{ approvedMonth }}</dd></div>
      <div><dt class="text-xs text-pencil">{{ t('home.kpi.late') }}</dt><dd class="mt-1 text-3xl font-semibold tracking-tight tabular-nums" :class="{ 'text-seal': lateCount }">{{ lateCount }}</dd></div>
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
          <ul class="mt-2 divide-y divide-line">
            <li v-for="s in list.items" :key="s.id" class="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <span class="grid size-7 shrink-0 place-items-center rounded-full bg-hover text-[11px] font-semibold text-pencil" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
              <RouterLink :to="`/ho-so/${s.id}`" class="min-w-0 flex-1 basis-40 leading-tight hover:underline">
                <span class="block truncate text-sm font-medium">{{ s.app.name }}</span>
                <span class="block truncate text-xs text-pencil">{{ s.submitter_name }}</span>
              </RouterLink>
              <span class="w-32 shrink-0 text-xs max-md:order-last max-md:w-auto max-md:pl-11" :class="status(s).cls">{{ status(s).text }}</span>
              <span class="w-40 shrink-0 text-right leading-tight tabular-nums">
                <span class="block truncate text-sm font-medium">{{ keyField(s)?.value }}</span>
                <span class="block text-xs text-pencil">{{ s.status === 'running' ? formatHours(hoursWaiting(s)) : ago(s.finished_at) }}</span>
              </span>
              <DecisionBar v-if="waitsOnMe(s)" compact class="shrink-0 md:w-28" :submission="s" @done="load" />
              <span v-else class="hidden w-28 shrink-0 md:block" aria-hidden="true" />
              <p v-if="suggestion(s)" class="w-full pl-11 text-xs text-pencil">{{ t('home.suggests') }} <strong class="font-medium text-ink">{{ t(suggestion(s).decision === 'approve' ? 'act.approve' : 'act.reject') }}</strong>: {{ suggestion(s).reason }}</p>
            </li>
          </ul>
        </section>
      </div>

      <!-- Cột phụ: lưới Tạo nhanh, mỗi ô một biểu tượng nét mảnh và tên ngắn. -->
      <section v-if="apps.length" class="min-w-0">
        <h2 class="text-sm font-semibold">{{ t('home.quick') }}</h2>
        <div class="mt-3 grid grid-cols-2 gap-2.5">
          <RouterLink
v-for="app in quick" :key="app.key" :to="`/gui/${app.key}`"
            class="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-line p-4 text-center text-sm transition-colors hover:bg-hover">
            <component :is="QUICK[app.key] ?? FileText" :size="22" :stroke-width="1.5" class="text-pencil" aria-hidden="true" />
            {{ quickName(app) }}
          </RouterLink>
        </div>
      </section>
    </div>
  </template>
  <p v-else-if="!failed" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
</template>
