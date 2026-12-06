<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Số liệu điều hành (không gian [D]): quyết định dựa trên dữ liệu thật của hồ sơ, không phải cảm tính.
Mọi con số tính từ hồ sơ và nhật ký bằng mã (metrics.js), mỗi dòng bấm vào được hồ sơ gốc.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Download } from 'lucide-vue-next'
import { gql } from '../lib.js'
import { computeMetrics, formatHours } from '../metrics.js'
import { computeMaturity, maturityLevel } from '../maturity.js'
import { download, toCsv, toJson } from '../exporter.js'
import { t } from '../i18n.js'
import RadarChart from '../components/RadarChart.vue'

const submissions = ref(null)
const extra = ref(null) // quy trình, phiên bản, đề xuất, nấc tự chủ: chỉ để chấm mức trưởng thành
let timer

async function load() {
  submissions.value = (await gql(`{ submission(order_by: {created_at: desc}, limit: 500) {
    id no status current_step waiting_role created_at finished_at
    app { key name } version { spec } app_version data
    events { step_key action actor_name note created_at }
    opinions { step_key }
  } }`)).submission
  try {
    extra.value = await gql(`{ apps: app(where: {status: {_eq: "published"}}) { key spec versions { version } changes { status } }
      autonomy: step_autonomy { app_key step_key level } }`)
  } catch { extra.value = null } // vai trò không đọc được: bỏ phần chấm điểm, các số liệu khác vẫn hiện
}
onMounted(() => { load(); timer = live(load) })
onUnmounted(() => timer?.())

const m = computed(() => submissions.value && computeMetrics(submissions.value))
const maturity = computed(() => submissions.value && extra.value && computeMaturity({ submissions: submissions.value, apps: extra.value.apps, autonomy: extra.value.autonomy }))
const stamp = () => new Date().toISOString().slice(0, 10)
const SPACES = ['H', 'P', 'D', 'I']
const maxHours = computed(() => Math.max(...(m.value?.steps.map((s) => s.avgHours) ?? [0]), 0.0001))
const SPACE_BAR = ['bg-emerald-500', 'bg-sky-500', 'bg-amber-500', 'bg-violet-500']
const ROLE_BAR = { manager: 'bg-sky-500', director: 'bg-emerald-500', accountant: 'bg-amber-500' }
// Nhanh nhất và chậm nhất trong các hồ sơ đã xong.
const spread = computed(() => {
  const hours = (submissions.value ?? []).filter((x) => x.finished_at).map((x) => (Date.parse(x.finished_at) - Date.parse(x.created_at)) / 36e5)
  return hours.length ? { max: Math.max(...hours), min: Math.min(...hours) } : null
})
</script>

<template>
  <div class="page-head">
    <h1 class="page-title">{{ t('stats.title') }}</h1>
    <div v-if="submissions" class="flex gap-2">
      <button type="button" class="btn-outline h-8" @click="download(`dxlab-nhat-ky-${stamp()}.csv`, toCsv(submissions), 'text/csv;charset=utf-8')"><Download :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('log.csv') }}</button>
      <button type="button" class="btn-outline h-8" @click="download(`dxlab-nhat-ky-${stamp()}.json`, toJson(submissions), 'application/json')"><Download :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('log.json') }}</button>
    </div>
  </div>

  <p v-if="!m" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
  <div v-else-if="m.total === 0" class="panel mt-8 px-4 py-5 text-pencil">
    {{ t('stats.empty') }}
  </div>

  <div v-else class="mt-6 space-y-8">
    <section aria-labelledby="overview-title">
      <h2 id="overview-title" class="sr-only">{{ t('stats.overview') }}</h2>
      <dl class="grid gap-4 sm:grid-cols-3">
        <div class="kpi p-4">
          <dt class="text-[12.5px] text-pencil">{{ t('stats.received') }}</dt><dd class="mt-1 text-[28px] font-semibold leading-tight tabular-nums">{{ m.total }}</dd>
          <dd class="mt-1.5"><span class="tag !h-[22px] !rounded-full !border-0 bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-400">{{ t('stats.chipStatus', { a: m.status.approved, r: m.status.running, j: m.status.rejected }) }}</span></dd>
        </div>
        <div class="kpi p-4">
          <dt class="text-[12.5px] text-pencil">{{ t('stats.avgTime') }}</dt><dd class="mt-1 text-[28px] font-semibold leading-tight tabular-nums">{{ m.finishedCount ? formatHours(m.avgDoneHours) : t('stats.none') }}</dd>
          <dd v-if="spread" class="mt-1.5"><span class="tag !h-[22px] !rounded-full !border-0 bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-400">{{ t('stats.chipTime', { max: formatHours(spread.max), min: formatHours(spread.min) }) }}</span></dd>
        </div>
        <div class="kpi p-4">
          <dt class="text-[12.5px] text-pencil">{{ t('stats.approvedRate') }}</dt><dd class="mt-1 text-[28px] font-semibold leading-tight tabular-nums">{{ m.approvedRate === null ? t('stats.none') : `${Math.round(m.approvedRate * 100)}%` }}</dd>
          <dd class="mt-1.5"><span class="tag !h-[22px] !rounded-full !border-0 bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-400">{{ t('stats.chipDecided', { a: m.status.approved, j: m.status.rejected }) }}</span></dd>
        </div>
      </dl>

      <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div class="panel flex flex-col p-5">
          <h2 class="text-sm font-semibold">{{ t('mat.short') }}</h2>
          <p v-if="!maturity" class="mt-4 text-pencil">{{ t('stats.none') }}</p>
          <p v-else-if="!maturity.enough" class="mt-4 text-pencil">{{ t('mat.need') }} {{ maturity.need }} {{ t('mat.have') }} {{ maturity.have }}.</p>
          <div v-else class="mt-3 grid flex-1 grid-cols-[1fr_auto] items-center gap-6">
            <div>
              <p class="num flex items-baseline gap-1.5"><span class="text-[40px] font-semibold leading-none tracking-tight">{{ maturity.overall ?? '–' }}</span><span class="text-xs text-pencil">/ 100</span></p>
              <p class="mt-2"><span class="tag tag-amber">{{ t('mat.level.' + maturityLevel(maturity.overall)) }}</span></p>
              <ul class="mt-4 space-y-2">
                <li v-for="(space, i) in SPACES" :key="space" class="grid grid-cols-[14px_1fr_28px] items-center gap-2 text-[13px]">
                  <span class="font-medium">{{ space }}</span>
                  <span class="h-1.5 overflow-hidden rounded-full bg-hover"><span class="block h-full rounded-full" :class="SPACE_BAR[i]" :style="{ width: `${maturity.spaces[space].score ?? 0}%` }" /></span>
                  <span class="num text-right">{{ maturity.spaces[space].score ?? 0 }}</span>
                </li>
              </ul>
            </div>
            <RadarChart compact class="!w-48" :scores="{ H: maturity.spaces.H.score, P: maturity.spaces.P.score, D: maturity.spaces.D.score, I: maturity.spaces.I.score }" />
          </div>
        </div>

        <div class="panel p-5">
          <h2 class="text-sm font-semibold">{{ t('stats.slowTitle') }}</h2>
          <ul class="mt-3 space-y-3.5">
            <li v-for="s in m.steps.slice(0, 5)" :key="s.process + s.step">
              <div class="flex items-baseline justify-between gap-3"><span class="font-medium">{{ s.step }}</span><span class="num text-[13px]">{{ formatHours(s.avgHours) }}</span></div>
              <p class="text-xs text-pencil">{{ s.process }}</p>
              <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-hover"><div class="h-full rounded-full" :class="ROLE_BAR[s.role] ?? 'bg-sky-500'" :style="{ width: `${(s.avgHours / maxHours) * 100}%` }" /></div>
            </li>
          </ul>
        </div>
      </div>

      <div class="panel mt-4">
        <h2 class="px-5 pb-1 pt-4 text-sm font-semibold">{{ t('stats.byApp') }}</h2>
        <table class="w-full text-left text-sm">
          <thead class="text-[12.5px] text-pencil"><tr><th class="px-5 py-2.5 font-normal">{{ t('stats.th.process') }}</th><th class="px-5 py-2.5 font-normal">{{ t('stats.th.total') }}</th><th class="px-5 py-2.5 font-normal">{{ t('stats.th.done') }}</th><th class="px-5 py-2.5 font-normal">{{ t('stats.th.running') }}</th><th class="px-5 py-2.5 font-normal">{{ t('stats.th.rejected') }}</th></tr></thead>
          <tbody>
            <tr v-for="a in m.apps" :key="a.name" class="h-11 border-t border-line">
              <th scope="row" class="px-5 font-normal">{{ a.name }}</th>
              <td class="num px-5 font-semibold">{{ a.total }}</td>
              <td v-for="k in ['approved', 'running', 'rejected']" :key="k" class="num px-5" :class="a[k] ? '' : 'text-zinc-300 dark:text-zinc-600'">{{ a[k] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
</div>
</template>
