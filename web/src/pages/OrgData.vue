<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Dữ liệu của tổ chức (không gian [D], chỉ giám đốc): mọi thứ tải về được ở định dạng mở để không lệ thuộc vào hệ thống,
kiểm chứng kho lạnh và nhật ký kiểm toán bằng một nút, và xem dữ liệu đi từ đâu tới đâu (phả hệ).
-->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowRight, Download, ShieldCheck } from 'lucide-vue-next'
import CategoryIcon from '../components/CategoryIcon.vue'
import { gql, getJson, downloadPath } from '../lib.js'
import { appJson, download, toCsv, toJson } from '../exporter.js'
import { t } from '../i18n.js'

const CATEGORY = { 'Nhân sự': 'bg-emerald-500/15 text-emerald-600', 'Tài chính': 'bg-sky-500/15 text-sky-700', 'Mua sắm': 'bg-amber-500/15 text-amber-600' } // i18n-ok: khóa dữ liệu nhóm hồ sơ
const apps = ref(null)
const edges = ref([])
// Luồng kỹ thuật (bảng → view/kho) gom lại thành nhãn dễ đọc như thiết kế; trùng nhãn thì gộp một dòng.
const flows = computed(() => {
  const rows = edges.value.map((e) => {
    const kind = e.via === 'view' ? 'report' : e.via === 'archiveFinished' ? 'cold' : 'metrics'
    const from = kind === 'report' ? 'new' : kind === 'cold' ? (e.from.endsWith('_event') ? 'log' : 'done') : e.from.endsWith('ai_opinion') ? 'ai' : 'both'
    return { from: `data.src.${from}`, to: `data.dst.${kind}` }
  })
  return rows.filter((r, i) => rows.findIndex((x) => x.from === r.from && x.to === r.to) === i)
})
const errors = reactive({ log: '', apps: '', verify: '', lineage: '' })
const busy = ref('')
const check = ref(null)
const stamp = () => new Date().toISOString().slice(0, 10)

onMounted(async () => {
  try {
    apps.value = (await gql(`{ app(where: {status: {_eq: "published"}}, order_by: {name: asc}) {
      key name category description spec versions(order_by: {version: desc}, limit: 1) { version } } }`)).app
  } catch (err) { errors.apps = t('data.fail', { err: err.message }) }
  try { edges.value = (await getJson('/lineage')).edges } catch (err) { errors.lineage = t('data.fail', { err: err.message }) }
})

/** Có lỗi thì hiện ngay dưới nút của mục đó, các mục khác vẫn dùng được. */
async function act(section, key, work) {
  busy.value = key
  errors[section] = ''
  try { await work() } catch (err) { errors[section] = t('data.fail', { err: err.message }) } finally { busy.value = '' }
}

const exportLog = (kind) => act('log', kind, async () => {
  const subs = (await gql(`{ submission(order_by: {created_at: desc}) {
    no status created_at finished_at data app { name } events { step_key action actor_name note created_at } } }`)).submission
  if (kind === 'csv') download(`dxlab-ho-so-${stamp()}.csv`, toCsv(subs), 'text/csv;charset=utf-8')
  else download(`dxlab-ho-so-${stamp()}.json`, toJson(subs), 'application/json')
})
const exportBpmn = (app) => act('apps', `bpmn-${app.key}`, () => downloadPath(`/apps/${app.key}/bpmn`, `${app.key}.bpmn`))
const exportApp = (app) => download(`${app.key}.json`, appJson(app), 'application/json')

const verify = () => act('verify', 'verify', async () => {
  check.value = null
  const [cold, audit] = await Promise.all([getJson('/archive/verify'), getJson('/audit/verify')])
  check.value = {
    archives: cold.archives, rows: audit.rows,
    problems: [...cold.problems.map((p) => t('data.badArchive', { id: p.id, error: p.error })), ...audit.broken.map((b) => t('data.badAudit', { id: b.id, error: b.problem }))],
  }
})
</script>

<template>
  <div class="page-head">
    <h1 class="page-title">{{ t('data.title') }}</h1>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn-outline h-8" :disabled="!!busy" @click="exportLog('csv')"><Download :size="14" :stroke-width="1.75" aria-hidden="true" />{{ busy === 'csv' ? t('data.preparing') : t('log.csv') }}</button>
      <button type="button" class="btn-outline h-8" :disabled="!!busy" @click="exportLog('json')"><Download :size="14" :stroke-width="1.75" aria-hidden="true" />{{ busy === 'json' ? t('data.preparing') : t('log.json') }}</button>
      <button type="button" class="btn-outline h-8" :disabled="!!busy" @click="verify"><ShieldCheck :size="14" :stroke-width="1.75" aria-hidden="true" />{{ busy === 'verify' ? t('data.verifying') : t('data.verify') }}</button>
    </div>
  </div>
  <p v-if="errors.log" class="mt-2 text-sm text-seal" role="alert">{{ errors.log }}</p>
  <p v-if="errors.verify" class="mt-2 text-sm text-seal" role="alert">{{ errors.verify }}</p>
  <div role="status" aria-live="polite">
    <p v-if="check && !check.problems.length" class="mt-3 text-emerald-600 dark:text-emerald-400">✓ {{ t('data.verifyOk', { archives: check.archives, rows: check.rows }) }}</p>
    <template v-else-if="check">
      <p class="mt-3 text-rose-600/90 dark:text-rose-400/90">{{ t('data.verifyBad', { n: check.problems.length }) }}</p>
      <ul class="mt-1 list-disc pl-5 text-sm text-rose-600/90 dark:text-rose-400/90">
        <li v-for="p in check.problems" :key="p">{{ p }}</li>
      </ul>
    </template>
  </div>

  <div class="mt-5 grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_1.45fr]">
    <section class="panel p-5">
      <h2 class="text-sm font-semibold">{{ t('data.appsTitle') }}</h2>
      <p v-if="apps === null && !errors.apps" class="mt-3 text-sm text-pencil">{{ t('common.loading') }}</p>
      <p v-else-if="apps?.length === 0" class="mt-3 text-sm text-pencil">{{ t('data.noApps') }}</p>
      <ul v-else-if="apps" class="mt-2">
        <li v-for="(app, i) in apps" :key="app.key" class="flex items-center gap-3 py-3" :class="i ? 'border-t border-line' : ''">
          <span class="grid size-7 shrink-0 place-items-center rounded-md" :class="CATEGORY[app.category] ?? 'bg-zinc-500/15 text-zinc-500'"><CategoryIcon :category="app.category" class="!text-current" /></span>
          <div class="min-w-0 flex-1 leading-tight">
            <div class="truncate font-medium">{{ app.name }}</div>
            <div class="mt-0.5 text-[12.5px] text-pencil">{{ t('proc.versionLong', { v: app.versions[0]?.version ?? 1 }) }}</div>
          </div>
          <button type="button" class="btn-outline !h-7 !px-2.5 !text-[12.5px]" :disabled="!!busy" :aria-label="t('data.getAs', { name: app.name, format: 'BPMN 2.0' })" @click="exportBpmn(app)">BPMN 2.0</button>
          <button type="button" class="btn-outline !h-7 !px-2.5 !text-[12.5px]" :aria-label="t('data.getAs', { name: app.name, format: 'JSON' })" @click="exportApp(app)">JSON</button>
        </li>
      </ul>
      <p v-if="errors.apps" class="mt-2 text-sm text-seal" role="alert">{{ errors.apps }}</p>
    </section>

    <section class="panel p-5">
      <h2 class="text-sm font-semibold">{{ t('data.lineageTitle') }}</h2>
      <table v-if="edges.length" class="mt-2 w-full text-left text-sm">
        <thead class="text-[12.5px] text-pencil">
          <tr><th class="py-2 font-normal">{{ t('data.from') }}</th><th class="w-6" /><th class="py-2 font-normal">{{ t('data.to') }}</th><th class="py-2 text-right font-normal">{{ t('data.via') }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="e in flows" :key="`${e.from}>${e.to}`" class="h-[47px] border-t border-line">
            <td class="pr-2 font-medium">{{ t(e.from) }}</td>
            <td class="text-pencil"><ArrowRight :size="14" :stroke-width="1.5" aria-hidden="true" /></td>
            <td class="pr-2 text-zinc-600 dark:text-zinc-400">{{ t(e.to) }}</td>
            <td class="text-right"><span class="tag tag-emerald"><span class="size-1.5 rounded-full bg-current" aria-hidden="true" />{{ t('data.auto') }}</span></td>
          </tr>
        </tbody>
      </table>
      <p v-if="errors.lineage" class="mt-2 text-sm text-seal" role="alert">{{ errors.lineage }}</p>
    </section>
  </div>
</template>
