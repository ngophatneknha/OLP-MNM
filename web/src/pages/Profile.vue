<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Trang cá nhân và trung tâm thông báo [H]. Thông báo suy ra từ hồ sơ thật: việc đang chờ tôi,
và kết quả mới của hồ sơ tôi đã gửi.
-->
<script setup>
import { live } from '../live.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Bell } from 'lucide-vue-next'
import { auth, gql, ago, initials, waitsOnMe } from '../lib.js'
import { t } from '../i18n.js'

const list = ref(null)
let timer
async function load() {
  list.value = (await gql(`{ submission(order_by: {created_at: desc}, limit: 100) {
    id no status current_step waiting_role submitter_id submitter_name created_at finished_at app { name } version { spec }
  } }`)).submission
}
onMounted(() => { load().catch(() => {}); timer = live(load) })
onUnmounted(() => timer?.())

const mine = computed(() => (list.value ?? []).filter((s) => s.submitter_id === auth.userId))
const waiting = computed(() => (list.value ?? []).filter(waitsOnMe))
const notices = computed(() => [
  ...waiting.value.map((s) => ({ s, at: s.created_at, kind: 'waiting' })),
  ...mine.value.filter((s) => s.finished_at).map((s) => ({ s, at: s.finished_at, kind: s.status })),
].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 15))
const TONE = { waiting: 'pill-wait', approved: 'pill-done', rejected: 'pill-stop' }
</script>

<template>
  <h1 class="page-title">{{ t('me.title') }}</h1>
  <div class="card mt-5 flex flex-wrap items-center gap-4 px-5 py-4">
    <span class="avatar h-12 w-12 text-base">{{ initials(auth.name) }}</span>
    <div class="min-w-0 flex-1">
      <div class="text-lg font-semibold tracking-[-0.02em]">{{ auth.name }}</div>
      <div class="text-sm text-pencil">{{ t('me.role') }}: {{ t(`role.${auth.role}`) }}</div>
    </div>
    <dl class="flex gap-8 text-sm">
      <div><dt class="text-pencil">{{ t('me.sent') }}</dt><dd class="num text-xl font-semibold">{{ mine.length }}</dd></div>
      <div><dt class="text-pencil">{{ t('me.waiting') }}</dt><dd class="num text-xl font-semibold">{{ waiting.length }}</dd></div>
    </dl>
  </div>
  <h2 class="mt-8 flex items-center gap-2 text-sm font-semibold"><Bell :size="16" aria-hidden="true" /> {{ t('me.notices') }}</h2>
  <p v-if="list && !notices.length" class="card mt-3 px-4 py-4 text-pencil">{{ t('me.none') }}</p>
  <ul class="mt-3 flex flex-col gap-2.5">
    <li v-for="n in notices" :key="n.kind + n.s.id">
      <RouterLink :to="`/ho-so/${n.s.id}`" class="card flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 transition-colors hover:border-edge">
        <span class="pill" :class="TONE[n.kind]">{{ t(n.kind === 'waiting' ? 'status.running' : `status.${n.kind}`) }}</span>
        <span class="min-w-0 flex-1 text-sm">{{ n.s.app.name }} #{{ n.s.no }} {{ t(`notice.${n.kind}`) }}</span>
        <span class="text-xs text-pencil">{{ ago(n.at) }}</span>
      </RouterLink>
    </li>
  </ul>
</template>
