<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Quy trình được quản lý như mã nguồn mở: lịch sử phiên bản, đề xuất thay đổi (có kiểm tra tự động
và chạy thử trên hồ sơ cũ, người khác duyệt mới phát hành), góp ý / báo lỗi. Ai cũng xem được.
-->
<script setup>
import { live } from '../live.js'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { auth, gql, diffSpec, formatTime, downloadPath } from '../lib.js'
import { appJson, download } from '../exporter.js'
import SignatureRow from '../components/SignatureRow.vue'
import ProcessFlow from '../components/ProcessFlow.vue'
import { t } from '../i18n.js'

const apps = ref(null)
const selectedKey = ref('')
const error = ref('')
const reviewNotes = reactive({})
const issue = reactive({ title: '', body: '' })
const issueOpen = ref(false)
const issueTitle = ref(null)
const feedbackBtn = ref(null)
let timer

const QUERY = `{ app(order_by: {name: asc}) {
  key name status spec category description
  versions(order_by: {version: desc}) { version spec note author_name reviewer_name created_at }
  changes(order_by: {id: desc}) { id name spec note status checks author_id author_name reviewer_name review_note created_at decided_at }
  issues(order_by: {id: desc}) { id title body status author_name created_at }
} }`

async function load() {
  try {
    apps.value = (await gql(QUERY)).app
    if (!selectedKey.value && apps.value.length) selectedKey.value = apps.value[0].key
  } catch (err) {
    error.value = t('proc.errLoad', { err: err.message })
  }
}
onMounted(() => { load(); timer = live(load) })
onUnmounted(() => timer?.())

const app = computed(() => apps.value?.find((a) => a.key === selectedKey.value))
const openChanges = computed(() => app.value?.changes.filter((c) => c.status === 'open') ?? [])
const decidedChanges = computed(() => app.value?.changes.filter((c) => c.status !== 'open') ?? [])
const canReview = (change) => auth.role === 'director' && change.author_id !== auth.userId
const passed = (change) => change.checks && change.checks.errors.length === 0

async function run(action) {
  error.value = ''
  try {
    await action()
    await load()
  } catch (err) {
    error.value = t('proc.errDo', { err: err.message })
  }
}

const decide = (change, status) => run(() => gql(
  'mutation($id: bigint!, $s: String!, $n: String) { update_app_change_by_pk(pk_columns: {id: $id}, _set: {status: $s, review_note: $n}) { id } }',
  { id: change.id, s: status, n: reviewNotes[change.id] || null }))

const sendIssue = () => run(async () => {
  await gql('mutation($o: app_issue_insert_input!) { insert_app_issue_one(object: $o) { id } }',
    { o: { app_key: app.value.key, title: issue.title.trim(), body: issue.body.trim() || null } })
  issue.title = issue.body = ''
  toggleIssue(false)
})
/** Mẫu góp ý chỉ mở khi người dùng cần; đóng lại thì trả con trỏ về nút, mở thì đưa vào ô đầu tiên. */
function toggleIssue(open) {
  issueOpen.value = open
  nextTick(() => (open ? issueTitle.value : feedbackBtn.value)?.focus())
}

const getBpmn = () => run(() => downloadPath(`/apps/${app.value.key}/bpmn`, `${app.value.key}.bpmn`))
const getJson = () => download(`${app.value.key}.json`, appJson(app.value), 'application/json')

const closeIssue = (item) => run(() => gql(
  'mutation($id: bigint!) { update_app_issue_by_pk(pk_columns: {id: $id}, _set: {status: "closed"}) { id } }', { id: item.id }))

const KIND_STYLE = { add: 'text-done', remove: 'text-seal', change: 'text-wait' }
const KIND_MARK = { add: '+', remove: '−', change: '~' }
const hours = (h) => Math.abs(h) >= 24 ? t('unit.days', { n: (Math.abs(h) / 24).toFixed(1) }) : t('unit.hours', { n: Math.abs(h).toFixed(1) })
</script>

<template>
  <h1 class="page-title">{{ t('nav.processes') }}</h1>
  <p class="page-lead">{{ t('proc.hint') }}</p>
  <p v-if="error" class="mt-4 rounded-xl bg-seal-wash p-3 text-sm text-seal" role="alert">{{ error }}</p>
  <p v-if="apps === null && !error" class="mt-6 text-sm text-pencil">{{ t('common.loading') }}</p>
  <p v-else-if="apps && apps.length === 0" class="panel p-5 mt-6 text-sm text-pencil">{{ t('proc.none') }}</p>

  <div v-if="app" class="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
    <!-- Danh sách quy trình luôn hiện (bên trái, hoặc một hàng cuộn ngang trên điện thoại) thay cho ô chọn ẩn tên. -->
    <nav :aria-label="t('proc.pick')">
      <ul class="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        <li v-for="a in apps" :key="a.key" class="shrink-0">
          <button type="button" class="w-full whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-sm transition-colors lg:whitespace-normal" :class="a.key === selectedKey ? 'bg-black/[0.06] font-semibold text-ink' : 'text-[#475569] hover:bg-black/[0.04] hover:text-ink'" :aria-current="a.key === selectedKey ? 'true' : undefined" @click="selectedKey = a.key">{{ a.name }}</button>
        </li>
      </ul>
    </nav>

    <div class="min-w-0">
      <section class="panel p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">{{ app.name }}</h2>
          <span class="pill pill-plain">{{ t('proc.version', { v: app.versions[0]?.version ?? 1 }) }}</span>
        </div>
        <div class="mt-3"><ProcessFlow :spec="app.spec" /></div>
        <div class="mt-3"><SignatureRow :spec="app.spec" /></div>
        <div v-if="app.status === 'published'" class="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          <button type="button" class="btn-quiet" @click="getBpmn">{{ t('proc.getBpmn') }}</button>
          <button type="button" class="btn-quiet" @click="getJson">{{ t('proc.getJson') }}</button>
        </div>
      </section>

      <section class="mt-8">
        <h2 class="section-title">{{ t('proc.openChanges') }} <span class="pill ml-1 pill-wait">{{ openChanges.length }}</span></h2>
        <p v-if="openChanges.length === 0" class="panel p-5 mt-3 text-sm text-pencil">
          {{ t('proc.noChanges') }}
        </p>
        <article v-for="change in openChanges" :key="change.id" class="panel p-5 mt-3">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h3 class="font-semibold">#{{ change.id }} · {{ change.note }}</h3>
            <span class="text-xs text-pencil">{{ change.author_name }} · {{ formatTime(change.created_at) }}</span>
          </div>

          <h4 class="mt-4 text-sm font-medium text-ink">{{ t('proc.vsCurrent') }}</h4>
          <ul class="mt-1 space-y-0.5 font-mono text-sm">
            <li v-for="(line, i) in diffSpec(app.spec, change.spec)" :key="i" :class="KIND_STYLE[line.kind]">{{ KIND_MARK[line.kind] }} {{ line.text }}</li>
          </ul>
          <div class="mt-3 text-sm font-medium text-ink">{{ t('proc.after') }}</div>
          <div class="mt-2"><SignatureRow :spec="change.spec" /></div>

          <h4 class="mt-4 text-sm font-medium text-ink">{{ t('proc.checks') }}</h4>
          <p v-if="!change.checks" class="mt-1 text-sm text-pencil">{{ t('proc.checking') }}</p>
          <template v-else>
            <ul v-if="change.checks.errors.length" class="mt-1 list-disc pl-5 text-sm text-seal">
              <li v-for="e in change.checks.errors" :key="e">{{ e }}</li>
            </ul>
            <div v-else class="mt-1 text-sm">
              <p class="text-done">{{ t('proc.valid') }}</p>
              <p class="mt-1">
                {{ t('proc.simA') }} <strong>{{ change.checks.simulation.total }}</strong> {{ t('proc.simB') }}
                <strong>{{ change.checks.simulation.changed }}</strong> {{ t('proc.simC') }}
                <template v-if="change.checks.simulation.savedHoursPerSubmission">
                  {{ t('proc.waitEst') }}
                  {{ t(change.checks.simulation.savedHoursPerSubmission > 0 ? 'proc.less' : 'proc.more') }}
                  <strong>{{ hours(change.checks.simulation.savedHoursPerSubmission) }}</strong> {{ t('proc.perReq') }}
                </template>
              </p>
              <table v-if="change.checks.simulation.steps.length" class="mt-2 w-full max-w-lg text-left text-sm">
                <thead class="text-xs text-pencil"><tr><th class="py-1 font-medium">{{ t('proc.th.step') }}</th><th class="font-medium">{{ t('proc.th.count') }}</th><th class="font-medium">{{ t('proc.th.avg') }}</th></tr></thead>
                <tbody>
                  <tr v-for="s in change.checks.simulation.steps" :key="s.key" class="border-t border-line">
                    <td class="py-1">{{ s.name }}</td>
                    <td :class="{ 'font-semibold text-wait': s.before !== s.after }">{{ s.before }} → {{ s.after }}</td>
                    <td class="text-pencil">{{ s.avgHours ? hours(s.avgHours) : '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <div v-if="canReview(change)" class="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <input v-model="reviewNotes[change.id]" class="input max-w-xs" :placeholder="t('proc.note')" :aria-label="t('proc.noteLabel')" />
            <button class="btn-primary" :disabled="!passed(change)" @click="decide(change, 'merged')">{{ t('proc.accept') }}</button>
            <button class="btn-danger" @click="decide(change, 'rejected')">{{ t('dec.reject') }}</button>
          </div>
          <p v-else class="mt-4 border-t border-line pt-3 text-xs text-pencil">
            {{ t('proc.directorDecides') }}
          </p>
        </article>
      </section>

      <section class="mt-8">
        <h2 class="section-title">{{ t('proc.history') }}</h2>
        <ol class="mt-3 space-y-3">
          <li v-for="(v, i) in app.versions" :key="v.version" class="panel p-5">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h3 class="font-semibold">v{{ v.version }} · {{ v.note }}</h3>
              <span class="text-xs text-pencil">
                {{ v.author_name }}<template v-if="v.reviewer_name"> · {{ t('proc.reviewedBy', { who: v.reviewer_name }) }}</template> · {{ formatTime(v.created_at) }}
              </span>
            </div>
            <ul v-if="app.versions[i + 1]" class="mt-2 space-y-0.5 font-mono text-sm">
              <li v-for="(line, j) in diffSpec(app.versions[i + 1].spec, v.spec)" :key="j" :class="KIND_STYLE[line.kind]">{{ KIND_MARK[line.kind] }} {{ line.text }}</li>
            </ul>
          </li>
        </ol>
        <ul v-if="decidedChanges.some((c) => c.status === 'rejected')" class="mt-3 space-y-1 text-sm text-pencil">
          <li v-for="c in decidedChanges.filter((x) => x.status === 'rejected')" :key="c.id">
            {{ t('proc.rejectedLine', { id: c.id, note: c.note, who: c.reviewer_name }) }}<template v-if="c.review_note">: {{ c.review_note }}</template>
          </li>
        </ul>
      </section>

      <section class="mt-8">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="section-title">{{ t('proc.issues') }}</h2>
          <button ref="feedbackBtn" type="button" class="btn-quiet" :aria-expanded="issueOpen" aria-controls="issue-form" @click="toggleIssue(!issueOpen)">{{ t('proc.feedback') }}</button>
        </div>
        <form v-if="issueOpen" id="issue-form" class="panel p-5 mt-3 space-y-3" @submit.prevent="sendIssue">
          <div>
            <label class="label" for="issue-title">{{ t('proc.issueLabel') }}</label>
            <input id="issue-title" ref="issueTitle" v-model="issue.title" class="input" :placeholder="t('proc.issuePh')" />
          </div>
          <textarea v-model="issue.body" class="input" rows="2" :placeholder="t('proc.issueMore')" :aria-label="t('proc.issueMore')" />
          <div class="flex flex-wrap gap-2">
            <button class="btn-primary" :disabled="issue.title.trim().length < 5">{{ t('proc.send') }}</button>
            <button type="button" class="btn-quiet" @click="toggleIssue(false)">{{ t('proc.cancel') }}</button>
          </div>
        </form>
        <article v-for="item in app.issues" :key="item.id" class="panel p-5 mt-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-medium" :class="{ 'text-pencil line-through': item.status === 'closed' }">#{{ item.id }} · {{ item.title }}</h3>
            <span class="pill" :class="item.status === 'open' ? 'pill-wait' : 'pill-plain'">{{ t(item.status === 'open' ? 'proc.open' : 'proc.closed') }}</span>
          </div>
          <p v-if="item.body" class="mt-1 text-sm text-pencil">{{ item.body }}</p>
          <div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-pencil">
            <span>{{ item.author_name }} · {{ formatTime(item.created_at) }}</span>
            <button v-if="item.status === 'open' && ['manager', 'director'].includes(auth.role)" class="text-pen hover:underline" @click="closeIssue(item)">{{ t('proc.markClosed') }}</button>
          </div>
        </article>
      </section>
    </div>
  </div>
</template>
