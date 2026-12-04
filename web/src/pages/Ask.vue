<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Hỏi đáp tài liệu [I]: trợ lý chỉ trả lời từ hồ sơ và tệp mà người hỏi được xem, mỗi ý dẫn nguồn để bấm vào kiểm chứng.
Nội dung trích dẫn dựng bằng văn bản thuần (không v-html) vì tệp do người dùng tải lên.
-->
<script setup>
import { computed, onMounted, ref } from 'vue'
import { Check, ChevronUp, FileText, ClipboardList } from 'lucide-vue-next'
import { getJson, gql, postJson } from '../lib.js'
import { snippetParts } from '../snippet.js'
import { t } from '../i18n.js'

const question = ref('')
const busy = ref(false)
const result = ref(null)
const failed = ref('')
const enabled = ref(true) // hỏi máy chủ trước, để không bắt người dùng gõ câu hỏi rồi mới biết tính năng đang tắt
const files = ref([])
const procs = ref([])
const groups = computed(() => [{ key: 'files', items: files.value }, { key: 'procs', items: procs.value }])
const total = computed(() => files.value.length + procs.value.length)
onMounted(async () => {
  try {
    const d = await gql('{ attachment(order_by: {created_at: desc}, limit: 50) { name } app(where: {status: {_eq: "published"}}, order_by: {name: asc}) { name } }')
    files.value = d.attachment.map((x) => x.name)
    procs.value = d.app.map((x) => x.name)
  } catch { /* danh sách nguồn chỉ để xem; lỗi thì để trống */ }
})
onMounted(async () => { try { enabled.value = (await getJson('/ask')).enabled } catch { /* không hỏi được thì cứ để ô hỏi, lỗi sẽ hiện khi gửi */ } })

async function ask() {
  if (question.value.trim().length < 2) return
  busy.value = true
  failed.value = ''
  try {
    result.value = await postJson('/ask', { question: question.value })
  } catch (err) {
    result.value = null
    failed.value = err.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <h1 class="page-title">{{ t('ask.title') }}</h1>

  <div class="mt-5 grid grid-cols-1 items-stretch gap-5 xl:grid-cols-[1fr_340px]">
    <div class="mx-auto flex w-full max-w-[668px] flex-col justify-center">
      <p v-if="!enabled" class="mb-2 flex items-center justify-center gap-1.5 text-xs text-pencil" role="status"><span class="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />{{ t('ask.off') }}</p>
      <form class="card relative p-3 shadow-[0_1px_3px_rgba(0,0,0,0.05)]" @submit.prevent="ask">
        <label class="sr-only" for="q">{{ t('ask.label') }}</label>
        <textarea id="q" v-model="question" class="block h-[92px] w-full resize-none rounded-xl border border-line bg-ground px-3 py-2.5 pr-12 text-sm text-ink outline-none transition-colors focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:cursor-not-allowed disabled:opacity-60 dark:focus:border-white/25 dark:focus:ring-white/10" maxlength="500" :disabled="!enabled" @keydown.enter.exact.prevent="ask" />
        <button class="absolute bottom-3 right-3 grid size-8 place-items-center rounded-full bg-hover text-pencil transition-colors enabled:bg-zinc-900 enabled:text-white dark:enabled:bg-white dark:enabled:text-zinc-950" :disabled="!enabled || busy || question.trim().length < 2" :aria-label="t('ask.go')">
          <ChevronUp :size="16" aria-hidden="true" />
        </button>
      </form>
      <div class="mt-3 flex flex-wrap justify-center gap-2">
        <button v-for="n in 3" :key="n" type="button" class="rounded-full border border-line bg-surface px-3 py-1 text-xs text-pencil transition-colors enabled:hover:text-ink" :disabled="!enabled" @click="question = t(`ask.ex${n}`)">{{ t(`ask.ex${n}`) }}</button>
      </div>
    </div>

    <aside class="panel min-h-[630px] p-5">
      <h2 class="flex items-center justify-between text-sm font-semibold">{{ t('ask.knowledge') }}<span class="text-xs font-normal text-pencil tabular-nums">{{ total }}/{{ total }}</span></h2>
      <template v-for="g in groups" :key="g.key">
        <p class="mt-4 text-xs text-pencil">{{ t(`ask.group.${g.key}`) }} <span class="ml-1 tabular-nums">{{ g.items.length }}</span></p>
        <ul class="mt-3 space-y-3.5">
          <li v-for="it in g.items" :key="it" class="flex items-center gap-2.5 text-[13px]"><span class="grid size-4 shrink-0 place-items-center rounded bg-emerald-600 text-white"><Check :size="12" :stroke-width="3" aria-hidden="true" /></span><span :class="g.key === 'files' ? 'font-mono' : ''">{{ it }}</span></li>
        </ul>
      </template>
    </aside>
  </div>

  <p v-if="failed" class="mt-4 rounded-xl bg-rose-500/[0.08] px-4 py-3 text-sm text-rose-600/90 dark:text-rose-400/90" role="alert">{{ failed }}</p>

  <div v-if="result" class="mt-6 space-y-6" aria-live="polite">
    <section v-if="result.answer || result.answerError">
      <h2 class="text-sm font-semibold">{{ t('ask.answer') }}</h2>
      <p v-if="result.answer" class="sticky-note mt-2 whitespace-pre-line">{{ result.answer }}</p>
      <p v-else class="mt-2 text-sm text-pencil">{{ result.answerError }}</p>
    </section>
    <section v-if="result.sources.length">
      <h2 class="text-sm font-semibold">{{ t('ask.sources') }}</h2>
      <ol class="panel mt-2 divide-y divide-line">
        <li v-for="(s, i) in result.sources" :key="s.id" class="panel-row items-start">
          <span class="avatar mt-0.5" aria-hidden="true">{{ i + 1 }}</span>
          <div class="min-w-0 flex-1">
            <RouterLink :to="`/ho-so/${s.submission_id}`" class="inline-flex items-center gap-1.5 font-medium hover:text-pen hover:underline">
              <component :is="s.kind === 'file' ? FileText : ClipboardList" :size="16" aria-hidden="true" />
              {{ s.title }}<template v-if="s.name"> · {{ s.name }}</template>
            </RouterLink>
            <p class="mt-1 whitespace-pre-line break-words text-sm text-pencil">
              <template v-for="(p, j) in snippetParts(s.snippet)" :key="j"><mark v-if="p.hit" class="rounded bg-note px-0.5 text-ink">{{ p.text }}</mark><template v-else>{{ p.text }}</template></template>
            </p>
          </div>
        </li>
      </ol>
    </section>
    <p v-else-if="!result.answer" class="text-pencil">{{ t('ask.none') }}</p>
  </div>
</template>
