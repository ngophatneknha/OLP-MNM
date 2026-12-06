<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Bảng công việc [H]: hồ sơ xếp cột theo tình trạng (Kanban), dữ liệu lấy thẳng từ hồ sơ thật, không có thẻ nhập tay.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Plus, Search } from 'lucide-vue-next'
import { auth, gql, initials, keyField, stepOf, waitsOnMe, ROLE_LABEL, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
import { hoursWaiting, isOverdue } from '../hints.js'
import { WAIT_LIMIT_HOURS } from '../maturity.js'
import { TAG, shortName } from '../appTag.js'
import { t } from '../i18n.js'

const LIMIT = 15 // cột dài thì chỉ hiện việc mới nhất để bảng còn đọc được
const list = ref(null)
let timer
async function load() {
  list.value = (await gql(`{ submission(order_by: {created_at: desc}, limit: 200) { ${SUBMISSION_FIELDS} } }`)).submission
}
onMounted(() => { load().catch(() => {}); timer = live(load) })
onUnmounted(() => timer?.())

const query = ref('')
const chip = ref('all')
const CHIPS = ['all', 'late', 'mine']
const columns = computed(() => {
  const q = query.value.trim().toLowerCase()
  const keep = (s) => (chip.value === 'late' ? isOverdue(s) : chip.value === 'mine' ? s.submitter_id === auth.userId : true)
  const all = (list.value ?? []).filter((s) => keep(s) && (!q || `${s.app.name} ${s.no} ${s.submitter_name} ${keyField(s)?.value ?? ''}`.toLowerCase().includes(q)))
  return [
    { key: 'mine', title: t('board.mine'), dot: 'bg-amber-500', bar: 'border-b-amber-500', items: all.filter(waitsOnMe) },
    { key: 'others', title: t('board.others'), dot: 'bg-sky-500', bar: 'border-b-sky-500', items: all.filter((s) => s.status === 'running' && !waitsOnMe(s)) },
    { key: 'approved', title: t('board.done'), dot: 'bg-emerald-500', bar: 'border-b-emerald-500', items: all.filter((s) => s.status === 'approved') },
    { key: 'rejected', title: t('board.refused'), dot: 'bg-rose-500', bar: 'border-b-rose-500', items: all.filter((s) => s.status === 'rejected') },
  ]
})
// Dòng tiến độ: các bước đã qua là chấm xanh, bước hiện tại chấm vàng; hồ sơ xong thì mọi chấm xanh, bị từ chối thì chấm cuối đỏ.
const track = (s) => {
  const steps = s.version.spec.steps
  const at = Math.max(0, steps.findIndex((x) => x.key === s.current_step))
  if (s.status === 'approved') return { dots: steps.map(() => 'bg-emerald-500'), label: t('board.done') }
  const refused = s.status === 'rejected'
  const last = s.events.findLast((e) => e.action === 'reject')
  const rejectAt = refused ? Math.max(0, steps.findIndex((x) => x.key === last?.step_key)) : at
  if (refused) return { dots: steps.map((_, i) => (i < rejectAt ? 'bg-emerald-500' : i === rejectAt ? 'bg-rose-500' : 'bg-zinc-200 dark:bg-white/15')).slice(0, rejectAt + 2), label: t('board.refusedBy', { role: ROLE_LABEL[steps[rejectAt]?.role] ?? '' }) }
  const step = stepOf(s)
  return { dots: steps.slice(0, at + 1).map((_, i) => (i < at ? 'bg-emerald-500' : 'bg-amber-500')), label: step?.type === 'task' ? t('board.doneBy', { role: ROLE_LABEL[step.role] ?? '' }) : step?.name }
}
const lateDays = (s) => Math.ceil((hoursWaiting(s) - WAIT_LIMIT_HOURS) / 24)
</script>

<template>
  <h1 class="page-title">{{ t('board.title') }}</h1>
  <p v-if="!list" class="mt-8 text-pencil">{{ t('board.loading') }}</p>
  <template v-else>
    <div class="mt-5 flex flex-wrap items-center gap-2.5">
      <div class="flex gap-0.5 rounded-[9px] bg-zinc-100 p-[3px] dark:bg-white/5">
        <span class="inline-flex h-[26px] items-center rounded-[7px] bg-surface px-3 text-[13px] text-ink ring-1 ring-line">{{ t('board.kanban') }}</span>
        <RouterLink to="/" class="inline-flex h-[26px] items-center rounded-[7px] px-3 text-[13px] text-pencil hover:text-ink">{{ t('board.list') }}</RouterLink>
      </div>
      <div class="ml-auto flex flex-wrap items-center gap-2">
        <label class="relative">
          <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
          <input v-model="query" type="search" class="search" :placeholder="t('board.search')" :aria-label="t('board.search')">
        </label>
        <div class="flex gap-2">
          <button
v-for="c in CHIPS" :key="c" type="button" class="chip"
            :class="{ 'chip-on': chip === c }" @click="chip = c">
{{ t(`board.chip.${c}`) }}
</button>
        </div>
        <RouterLink to="/gui" class="btn-cta h-8"><Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('home.create') }}</RouterLink>
      </div>
    </div>

    <div class="mt-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
      <div v-for="col in columns" :key="col.key" class="card flex h-[54px] items-center justify-between border-b-2 px-4" :class="col.bar">
        <span class="mt-1.5 text-[13px] text-zinc-600 dark:text-zinc-400">{{ col.title }}</span><b class="text-[22px] font-semibold tabular-nums">{{ col.items.length }}</b>
      </div>
    </div>

    <div class="mt-[26px] grid grid-cols-2 items-start gap-4 xl:grid-cols-4">
      <section v-for="col in columns" :key="col.key" :aria-label="col.title" class="min-w-0">
        <h2 class="mb-3 flex items-center gap-2 text-sm font-semibold">
          <span class="size-1.5 rounded-full" :class="col.dot" aria-hidden="true" />{{ col.title }}
          <span class="inline-grid h-5 place-items-center rounded-full bg-hover px-2 text-xs font-normal text-pencil tabular-nums">{{ col.items.length }}</span>
        </h2>
        <ul class="flex flex-col gap-3">
          <li v-for="s in col.items.slice(0, LIMIT)" :key="s.id" class="card px-3.5 pb-3 pt-3.5">
            <div class="flex items-center gap-2">
              <span class="tag" :class="TAG[s.app.key] ?? 'tag-zinc'">{{ shortName(s.app) }}</span>
              <span class="text-[12.5px] text-pencil">#{{ s.no }}</span>
              <span v-if="isOverdue(s)" class="late ml-auto">{{ t('board.late', { n: lateDays(s) }) }}</span>
            </div>
            <RouterLink :to="`/ho-so/${s.id}`" class="mt-2 block text-[14px] hover:underline">{{ s.app.name }}</RouterLink>
            <p class="mt-0.5 truncate text-[13px] font-semibold">{{ keyField(s)?.value }}</p>
            <div class="mt-2 flex items-center gap-1.5 text-[12.5px] text-zinc-600 dark:text-zinc-400">
              <template v-for="(d, i) in track(s).dots" :key="i">
                <span v-if="i" class="h-px w-2.5 bg-edge" aria-hidden="true" />
                <span class="size-1.5 rounded-full" :class="d" aria-hidden="true" />
              </template>
              <span class="ml-0.5">{{ track(s).label }}</span>
            </div>
            <div class="mt-2.5 flex items-center gap-2 border-t border-line pt-2">
              <span class="inline-grid size-[22px] place-items-center rounded-full bg-hover text-[9.5px] font-semibold text-pencil" aria-hidden="true">{{ initials(s.submitter_name || t('board.auto')) }}</span>
              <span class="text-[13px] text-zinc-600 dark:text-zinc-400">{{ s.submitter_name || t('board.auto') }}</span>
              <DecisionBar v-if="waitsOnMe(s)" compact icons class="ml-auto" :submission="s" @done="load" />
            </div>
          </li>
        </ul>
        <p v-if="col.items.length > LIMIT" class="mt-2 px-1 text-xs text-pencil">+{{ col.items.length - LIMIT }} {{ t('board.more') }}</p>
      </section>
    </div>
  </template>
</template>
