<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Trang cá nhân và trung tâm thông báo [H]. Thông báo suy ra từ hồ sơ thật: việc đang chờ tôi,
và kết quả mới của hồ sơ tôi đã gửi.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { auth, gql, ago, initials, keyField, waitsOnMe, SUBMISSION_FIELDS } from '../lib.js'
import DecisionBar from '../components/DecisionBar.vue'
import { hoursWaiting } from '../hints.js'
import { shortName } from '../appTag.js'
import { t } from '../i18n.js'

const list = ref(null)
let timer
async function load() {
  list.value = (await gql(`{ submission(order_by: {created_at: desc}, limit: 100) { ${SUBMISSION_FIELDS} } }`)).submission
}
onMounted(() => { load().catch(() => {}); timer = live(load) })
onUnmounted(() => timer?.())

const mine = computed(() => (list.value ?? []).filter((s) => s.submitter_id === auth.userId))
const waiting = computed(() => (list.value ?? []).filter(waitsOnMe))
const tab = ref('waiting')
const rows = computed(() => (tab.value === 'waiting' ? waiting.value : mine.value))
const section = ref('info')
const jump = (key) => { section.value = key; document.getElementById(`me-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
const detail = (s) => [shortName(s.app), keyField(s)?.value, s.submitter_name].filter(Boolean).join(' • ')
const when = (s) => (s.status === 'running' ? t('me.waitDays', { n: Math.max(1, Math.floor(hoursWaiting(s) / 24)) }) : ago(s.finished_at))
const FACTS = computed(() => [['me.name', auth.name], ['me.account', auth.username], ['me.role', t(`role.${auth.role}`)], ['me.unit', auth.orgName]])
</script>

<template>
  <h1 class="page-title">{{ t('me.title') }}</h1>
  <div class="card mt-5 grid grid-cols-1 overflow-hidden md:grid-cols-[205px_1fr]">
    <nav class="border-b border-line p-3.5 md:border-b-0 md:border-r" :aria-label="t('me.title')">
      <button class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left" :class="section === 'info' ? 'bg-hover font-medium' : 'text-pencil'" @click="jump('info')">{{ t('me.account.tab') }}</button>
      <button class="mt-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left" :class="section === 'work' ? 'bg-hover font-medium' : 'text-pencil'" @click="jump('work')">
        {{ t('me.work') }}<span class="rounded-full bg-hover px-2 text-xs tabular-nums">{{ waiting.length }}</span>
      </button>
    </nav>

    <div>
      <section id="me-info" class="px-6 pb-6 pt-7 md:px-10">
        <h2 class="mb-3.5 text-sm font-semibold">{{ t('me.basic') }}</h2>
        <div class="grid h-[70px] grid-cols-[200px_1fr] items-center">
          <span class="text-pencil">{{ t('me.avatar') }}</span>
          <span class="flex items-center gap-3">
            <span class="avatar size-14 text-base font-medium">{{ initials(auth.name) }}</span>
            <span class="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400"><span class="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />{{ t('me.online') }}</span>
          </span>
        </div>
        <div v-for="[label, value] in FACTS" :key="label" class="grid h-[52px] grid-cols-[200px_1fr] items-center border-t border-line">
          <span class="text-pencil">{{ t(label) }}</span>
          <span v-if="label === 'me.role'"><span class="tag tag-emerald">{{ value }}</span></span>
          <span v-else>{{ value }}</span>
        </div>
      </section>

      <section class="border-t border-line px-6 py-8 md:px-10">
        <h2 class="mb-3.5 text-sm font-semibold">{{ t('me.overview') }}</h2>
        <div class="grid grid-cols-1 items-center gap-3 sm:grid-cols-[200px_1fr_1fr]">
          <span class="text-pencil">{{ t('me.files') }}</span>
          <div class="rounded-xl bg-hover px-4 py-4"><p class="text-pencil">{{ t('me.sentShort') }}</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ mine.length }}</p></div>
          <div class="rounded-xl bg-hover px-4 py-4"><p class="text-pencil">{{ t('me.toApprove') }}</p><p class="mt-1 text-2xl font-semibold tabular-nums">{{ waiting.length }}</p></div>
        </div>
      </section>

      <section id="me-work" class="border-t border-line px-6 pb-6 pt-7 md:px-10">
        <h2 class="mb-2.5 text-sm font-semibold">{{ t('me.work') }}</h2>
        <div class="mb-2.5 inline-flex gap-0.5 rounded-[9px] bg-zinc-100 p-[3px] dark:bg-white/5" role="tablist">
          <button
v-for="k in ['waiting', 'sent']" :key="k" role="tab" :aria-selected="tab === k" class="h-[26px] rounded-[7px] px-3 text-[13px]"
            :class="tab === k ? 'bg-surface text-ink ring-1 ring-line' : 'text-pencil hover:text-ink'" @click="tab = k">
{{ t(k === 'waiting' ? 'me.toApprove' : 'me.sentTab') }} ({{ (k === 'waiting' ? waiting : mine).length }})
</button>
        </div>
        <div v-for="s in rows" :key="s.id" class="flex items-center gap-3 border-t border-line py-2.5">
          <span class="size-1.5 shrink-0 rounded-full" :class="s.status === 'approved' ? 'bg-emerald-500' : s.status === 'rejected' ? 'bg-rose-500' : 'bg-amber-500'" aria-hidden="true" />
          <RouterLink :to="`/ho-so/${s.id}`" class="min-w-0 leading-tight hover:underline">
            <span class="block truncate text-[14px] font-medium">{{ s.app.name }} #{{ s.no }}</span>
            <span class="mt-1 block truncate text-[12.5px] text-pencil">{{ detail(s) }}</span>
          </RouterLink>
          <span class="ml-auto mr-1.5 shrink-0 text-[12.5px] text-pencil">{{ when(s) }}</span>
          <DecisionBar v-if="waitsOnMe(s)" compact approve-only :submission="s" @done="load" />
        </div>
      </section>
    </div>
  </div>
</template>
