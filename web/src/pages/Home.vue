<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bàn làm việc: ba chỉ số, nút tạo nhanh từng loại hồ sơ, rồi mỗi hồ sơ một hàng (việc chờ tôi đứng đầu, sau đó hồ sơ tôi đã gửi).
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Plus } from 'lucide-vue-next'
import { auth, gql, ago, initials, keyField, waitsOnMe, suggestion, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
import { t } from '../i18n.js'
import { readyToPromote } from '../autonomy.js'
import { hoursWaiting, isOverdue } from '../hints.js'
import { formatHours } from '../metrics.js'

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
const rows = computed(() => [...waiting.value, ...mine.value])

// Ba chỉ số tính trên mọi hồ sơ vai trò này được xem; hồ sơ xong tính theo tháng hiện tại.
const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
const openCount = computed(() => (submissions.value ?? []).filter((s) => s.status === 'running').length)
const approvedMonth = computed(() => (submissions.value ?? []).filter((s) => s.status === 'approved' && Date.parse(s.finished_at) >= monthStart).length)
const lateCount = computed(() => (submissions.value ?? []).filter((s) => isOverdue(s)).length)
const badge = (s) => {
  if (s.status === 'approved') return { cls: 'badge-done', label: 'badge.done' }
  if (s.status === 'rejected') return { cls: 'badge-late', label: 'badge.refused' }
  return isOverdue(s) ? { cls: 'badge-late', label: 'badge.late' } : { cls: 'badge-wait', label: 'badge.wait' }
}
</script>

<template>
  <h1 class="page-title">{{ t('nav.home') }}</h1>

  <p v-if="failed" class="mt-4 rounded-lg border border-seal/20 bg-seal-wash px-4 py-3 text-sm text-seal" role="alert">
    {{ t('home.failed', { err: failed }) }}
  </p>

  <template v-if="submissions">
    <!-- Tầng 1: ba chỉ số. -->
    <dl class="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
      <div class="kpi !p-4"><dt>{{ t('home.kpi.open') }}</dt><dd class="!text-2xl">{{ openCount }}</dd></div>
      <div class="kpi !p-4"><dt>{{ t('home.kpi.approved') }}</dt><dd class="!text-2xl">{{ approvedMonth }}</dd></div>
      <div class="kpi !p-4"><dt>{{ t('home.kpi.late') }}</dt><dd class="!text-2xl" :class="{ 'text-seal': lateCount }">{{ lateCount }}</dd></div>
    </dl>

    <p v-if="ready.length" class="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-pen/20 bg-pen-wash px-4 py-3 text-sm">
      <span>{{ t('ai.ready', { n: ready.length }) }}</span>
      <RouterLink to="/tro-ly" class="font-medium text-pen hover:underline">{{ t('ai.review') }}</RouterLink>
    </p>

    <!-- Tầng 2: nút tạo nhanh, chỉ có tên loại hồ sơ. -->
    <div v-if="apps.length" class="mt-6 flex flex-wrap items-center gap-2">
      <RouterLink v-for="app in apps" :key="app.key" :to="`/gui/${app.key}`" class="btn-quiet btn-sm">
        <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />{{ app.name }}
      </RouterLink>
    </div>

    <!-- Tầng 3: mỗi hồ sơ một hàng: người gửi và loại | giá trị | trạng thái | thao tác. -->
    <ul v-if="rows.length" class="panel mt-4">
      <li v-for="s in rows" :key="s.id" class="panel-row !flex-nowrap max-md:!flex-wrap">
        <span class="avatar" aria-hidden="true">{{ initials(s.submitter_name) }}</span>
        <RouterLink :to="`/ho-so/${s.id}`" class="min-w-0 flex-[2] basis-48 leading-tight hover:underline">
          <span class="block truncate font-medium">{{ s.submitter_name }}</span>
          <span class="block truncate text-xs text-pencil">{{ t('home.item', { name: s.app.name, no: s.no }) }}</span>
        </RouterLink>
        <span class="num min-w-0 flex-1 basis-28 truncate font-medium">{{ keyField(s)?.value }}</span>
        <span class="flex shrink-0 items-center gap-2">
          <span class="badge" :class="badge(s).cls">{{ t(badge(s).label) }}</span>
          <span class="num w-20 whitespace-nowrap text-xs text-pencil">{{ s.status === 'running' ? formatHours(hoursWaiting(s)) : ago(s.finished_at) }}</span>
        </span>
        <DecisionBar v-if="waitsOnMe(s)" class="shrink-0 justify-end !flex-nowrap md:w-52" :submission="s" @done="load" />
        <span v-else class="hidden w-52 shrink-0 md:block" aria-hidden="true" />
        <p v-if="suggestion(s)" class="w-full pl-11 text-xs text-pencil">{{ t('home.suggests') }} <strong class="font-medium text-ink">{{ t(suggestion(s).decision === 'approve' ? 'act.approve' : 'act.reject') }}</strong>: {{ suggestion(s).reason }}</p>
      </li>
    </ul>
  </template>
  <p v-else-if="!failed" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
</template>
