<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Dữ liệu của tổ chức (không gian [D], chỉ giám đốc): mọi thứ tải về được ở định dạng mở để không lệ thuộc vào hệ thống,
kiểm chứng kho lạnh và nhật ký kiểm toán bằng một nút, và xem dữ liệu đi từ đâu tới đâu (phả hệ).
-->
<script setup>
import { onMounted, reactive, ref } from 'vue'
import { Download, ShieldCheck } from 'lucide-vue-next'
import { gql, getJson, downloadPath } from '../lib.js'
import { appJson, download, toCsv, toJson } from '../exporter.js'
import { t } from '../i18n.js'

const apps = ref(null)
const edges = ref([])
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
  <h1 class="page-title">{{ t('data.title') }}</h1>
  <p class="page-lead">{{ t('data.lead') }}</p>

  <div class="mt-8 space-y-10">
    <section aria-labelledby="log-title">
      <h2 id="log-title" class="section-title">{{ t('data.logTitle') }}</h2>
      <p class="mt-1 max-w-[65ch] text-pencil">{{ t('data.logLead') }}</p>
      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" class="btn-quiet" :disabled="!!busy" @click="exportLog('csv')"><Download :size="16" aria-hidden="true" /> {{ busy === 'csv' ? t('data.preparing') : t('log.csv') }}</button>
        <button type="button" class="btn-quiet" :disabled="!!busy" @click="exportLog('json')"><Download :size="16" aria-hidden="true" /> {{ busy === 'json' ? t('data.preparing') : t('log.json') }}</button>
      </div>
      <p v-if="errors.log" class="mt-2 text-sm text-seal" role="alert">{{ errors.log }}</p>
    </section>

    <section aria-labelledby="apps-title">
      <h2 id="apps-title" class="section-title">{{ t('data.appsTitle') }}</h2>
      <p class="mt-1 max-w-[65ch] text-pencil">{{ t('data.appsLead') }}</p>
      <p v-if="apps === null && !errors.apps" class="mt-3 text-sm text-pencil">{{ t('common.loading') }}</p>
      <p v-else-if="apps?.length === 0" class="panel mt-3 px-4 py-5 text-sm text-pencil">{{ t('data.noApps') }}</p>
      <ul v-else-if="apps" class="panel mt-3">
        <li v-for="app in apps" :key="app.key" class="panel-row">
          <div class="min-w-[min(100%,12rem)] flex-1">
            <div class="font-medium">{{ app.name }}</div>
            <div class="text-xs text-pencil">{{ t('proc.version', { v: app.versions[0]?.version ?? 1 }) }}</div>
          </div>
          <button type="button" class="btn-quiet" :disabled="!!busy" :aria-label="t('data.getAs', { name: app.name, format: 'BPMN 2.0' })" @click="exportBpmn(app)">BPMN 2.0</button>
          <button type="button" class="btn-quiet" :aria-label="t('data.getAs', { name: app.name, format: 'JSON' })" @click="exportApp(app)">JSON</button>
        </li>
      </ul>
      <p v-if="errors.apps" class="mt-2 text-sm text-seal" role="alert">{{ errors.apps }}</p>
    </section>

    <section aria-labelledby="verify-title">
      <h2 id="verify-title" class="section-title">{{ t('data.verifyTitle') }}</h2>
      <p class="mt-1 max-w-[65ch] text-pencil">{{ t('data.verifyLead') }}</p>
      <button type="button" class="btn-primary mt-3" :disabled="!!busy" @click="verify"><ShieldCheck :size="16" aria-hidden="true" /> {{ busy === 'verify' ? t('data.verifying') : t('data.verify') }}</button>
      <div role="status" aria-live="polite">
        <p v-if="check && !check.problems.length" class="mt-3 text-done">✓ {{ t('data.verifyOk', { archives: check.archives, rows: check.rows }) }}</p>
        <template v-else-if="check">
          <p class="mt-3 text-seal">{{ t('data.verifyBad', { n: check.problems.length }) }}</p>
          <ul class="mt-1 list-disc pl-5 text-sm text-seal">
            <li v-for="p in check.problems" :key="p">{{ p }}</li>
          </ul>
        </template>
      </div>
      <p v-if="errors.verify" class="mt-2 text-sm text-seal" role="alert">{{ errors.verify }}</p>
    </section>

    <section aria-labelledby="lineage-title">
      <h2 id="lineage-title" class="section-title">{{ t('data.lineageTitle') }}</h2>
      <p class="mt-1 max-w-[65ch] text-pencil">{{ t('data.lineageLead') }}</p>
      <div v-if="edges.length" class="panel mt-3 overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs text-pencil">
            <tr><th class="px-4 py-2 font-medium">{{ t('data.from') }}</th><th class="px-4 py-2 font-medium">{{ t('data.to') }}</th><th class="px-4 py-2 font-medium">{{ t('data.via') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="e in edges" :key="`${e.from}>${e.to}`" class="border-t border-line">
              <td class="px-4 py-2 font-mono">{{ e.from }}</td>
              <td class="px-4 py-2 font-mono">{{ e.to }}</td>
              <td class="px-4 py-2 text-pencil">{{ e.via }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="errors.lineage" class="mt-2 text-sm text-seal" role="alert">{{ errors.lineage }}</p>
    </section>
  </div>
</template>
