<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Trợ lý AI "thử việc" (không gian [I]): ở mỗi bước duyệt, AI đi từ chạy bóng tới tự duyệt, nhưng chỉ khi có bằng chứng
khớp với quyết định của người. Giám đốc nâng nấc; trưởng phòng và giám đốc đều hạ nấc được bất cứ lúc nào.
-->
<script setup>
import { t } from '../i18n.js'
import { computed, onMounted, ref } from 'vue'
import { ArrowDown, ArrowUp, Check, X } from 'lucide-vue-next'
import { auth, gql, ago, toast, ROLE_LABEL, AUTONOMY } from '../lib.js'
import { MIN_DECISIONS, canRaise, evidence as evidenceOf } from '../autonomy.js'

const apps = ref(null)
const rows = ref([])
const opinions = ref([])
const isDirector = computed(() => auth.role === 'director')

async function load() {
  const data = await gql(`{
    app(where: {status: {_eq: "published"}}, order_by: {name: asc}) { key name spec }
    step_autonomy { app_key step_key level updated_by updated_at }
    ${isDirector.value ? 'ai_opinion(order_by: {id: desc}, limit: 400) { step_key level decision reason human_action matched sample created_at submission { id no app_key } }' : ''}
  }`)
  apps.value = data.app
  rows.value = data.step_autonomy
  opinions.value = data.ai_opinion ?? []
}
onMounted(load)

const levelOf = (appKey, stepKey) => rows.value.find((r) => r.app_key === appKey && r.step_key === stepKey)
const evidence = (appKey, stepKey, level) => evidenceOf(opinions.value, appKey, stepKey, level)

const sections = computed(() => (apps.value ?? []).map((app) => ({
  app,
  steps: app.spec.steps.filter((s) => s.type !== 'task').map((step) => {
    const row = levelOf(app.key, step.key)
    const level = row?.level ?? 1
    return { step, level, row, ev: evidence(app.key, step.key, level) }
  }),
})).filter((s) => s.steps.length))

async function setLevel(app, item, level) {
  try {
    await gql('mutation($a: String!, $s: String!, $l: Int!) { update_step_autonomy_by_pk(pk_columns: {app_key: $a, step_key: $s}, _set: {level: $l}) { level } }',
      { a: app.key, s: item.step.key, l: level })
    toast(t(level > item.level ? 'ast.raised' : 'ast.lowered', { step: item.step.name, level: AUTONOMY[level].name }))
    await load()
  } catch (err) {
    toast(err.message, false)
  }
}

const current = computed(() => Math.max(1, ...sections.value.flatMap((s) => s.steps.map((i) => i.level))))
const ROLE_DOT = { manager: 'bg-sky-500', director: 'bg-emerald-500', accountant: 'bg-amber-500' }
const recent = computed(() => opinions.value.filter((o) => o.matched !== null).slice(0, 8))
</script>

<template>
  <h1 class="page-title">{{ t('ast.title') }}</h1>

  <ol class="panel mt-5 flex items-center gap-3 px-6 py-4">
    <template v-for="(a, level) in AUTONOMY.slice(1)" :key="level">
      <li v-if="level" class="h-px flex-1 bg-line" aria-hidden="true" />
      <li class="flex items-center gap-2.5 text-[14px]" :aria-current="level + 1 === current ? 'step' : undefined">
        <span class="grid size-[22px] shrink-0 place-items-center rounded-full text-xs font-medium" :class="level + 1 === current ? 'bg-emerald-600 text-white' : 'border border-zinc-200 text-pencil dark:border-white/10'">{{ level + 1 }}</span>
        <span :class="level + 1 === current ? 'font-medium' : 'text-pencil'">{{ a.name }}</span>
      </li>
    </template>
  </ol>

  <p v-if="apps === null" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
  <p v-else-if="!sections.length" class="panel mt-8 px-4 py-5 text-pencil">{{ t('ast.none') }}</p>

  <!-- Một bảng cho mọi bước duyệt: so được các bước với nhau thay vì đọc từng khối giống hệt. -->
  <div v-if="sections.length" class="panel mt-4 overflow-x-auto">
    <table class="w-full text-left text-sm">
      <thead class="text-[12.5px] text-pencil">
        <tr>
          <th class="px-5 py-2.5 font-normal">{{ t('stats.th.process') }}</th>
          <th class="px-4 py-2.5 font-normal">{{ t('ast.th.step') }}</th>
          <th class="px-4 py-2.5 font-normal">{{ t('ast.th.level') }}</th>
          <th class="px-4 py-2.5 font-normal">{{ t('ast.th.proof') }}</th>
          <th class="px-5 py-2.5"><span class="sr-only">{{ t('ast.th.actions') }}</span></th>
        </tr>
      </thead>
      <tbody v-for="s in sections" :key="s.app.key" class="border-t border-line">
        <tr v-for="(item, i) in s.steps" :key="item.step.key" class="h-[62px]" :class="{ 'border-t border-line': i }">
          <th v-if="i === 0" scope="rowgroup" :rowspan="s.steps.length" class="px-5 align-top font-medium"><span class="block pt-5 text-[14px]">{{ s.app.name }}</span></th>
          <td class="px-4">
            <span class="flex items-start gap-2"><span class="mt-1.5 size-1.5 shrink-0 rounded-full" :class="ROLE_DOT[item.step.role] ?? 'bg-sky-500'" aria-hidden="true" /><span class="leading-tight"><span class="block text-[14px] font-medium">{{ item.step.name }}</span><span class="mt-1 block text-[12.5px] text-pencil">{{ ROLE_LABEL[item.step.role] }}</span></span></span>
          </td>
          <td class="px-4"><span class="tag !border-0 bg-zinc-100 text-zinc-700 dark:bg-white/5 dark:text-zinc-300">{{ t('ast.level', { n: item.level, name: AUTONOMY[item.level].name }) }}</span></td>
          <td class="min-w-48 px-4">
            <template v-if="isDirector && item.level < 4">
              <span class="flex items-center gap-2.5"><span class="h-1 w-16 overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/10"><span class="block h-1 bg-emerald-500" :style="{ width: `${Math.min(100, item.ev.total / MIN_DECISIONS * 100)}%` }" /></span><span class="num text-[13px] text-pencil">{{ t('ast.sample', { n: item.ev.total, max: MIN_DECISIONS }) }}</span></span>
            </template>
            <span v-else class="text-pencil">—</span>
          </td>
          <td class="px-5">
            <div class="flex justify-end gap-2">
              <button v-if="isDirector && item.level < 4" class="btn-outline !h-7 !px-2.5 !text-[12.5px]" :disabled="!canRaise(item.ev, item.level)" :aria-label="t('ast.raiseAria', { step: item.step.name, process: s.app.name })" @click="setLevel(s.app, item, item.level + 1)"><ArrowUp :size="13" aria-hidden="true" /> {{ t('ast.raise') }}</button>
              <button v-if="item.level > 1" class="btn-outline !h-7 !px-2.5 !text-[12.5px]" :aria-label="t('ast.lowerAria', { step: item.step.name, process: s.app.name })" @click="setLevel(s.app, item, item.level - 1)"><ArrowDown :size="14" aria-hidden="true" /> {{ t('ast.lower') }}</button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <section v-if="recent.length" class="mt-10" aria-labelledby="recent-title">
    <h2 id="recent-title" class="text-sm font-semibold">{{ t('ast.recent') }}</h2>
    <ul class="panel mt-3">
      <li v-for="(o, i) in recent" :key="i" class="panel-row">
        <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full" :class="o.matched ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-rose-500/[0.08] text-rose-600/90 dark:text-rose-400/90'">
          <Check v-if="o.matched" :size="16" :aria-label="t('ast.matched')" /><X v-else :size="16" :aria-label="t('ast.noMatch')" />
        </span>
        <div class="min-w-[min(100%,14rem)] flex-1">
          <RouterLink :to="`/ho-so/${o.submission.id}`" class="font-medium hover:text-pen hover:underline">{{ t('ast.request', { no: o.submission.no }) }}</RouterLink>
          <div class="text-sm text-pencil">{{ t(o.decision === 'approve' ? 'ast.leansApprove' : 'ast.leansReject', { reason: o.reason }) }}</div>
        </div>
        <span class="text-sm text-pencil">{{ t(o.human_action === 'approve' ? 'ast.humanApproved' : 'ast.humanRejected', { when: ago(o.created_at) }) }}</span>
      </li>
    </ul>
  </section>
</template>
