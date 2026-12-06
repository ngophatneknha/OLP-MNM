<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Tài liệu (không gian [H]): mọi tệp đính kèm mà tôi được phép xem, gom về một chỗ.
-->
<script setup>
import { t } from '../i18n.js'
import { computed, onMounted, ref } from 'vue'
import { ChevronDown, Download, File, Funnel, EllipsisVertical, Plus, Search } from 'lucide-vue-next'
import { gql, downloadFile, formatSize, ago, toast } from '../lib.js'
import Menu from '../components/Menu.vue'
import { TAG, shortName } from '../appTag.js'

const files = ref(null)
const query = ref('')
const app = ref('all')
const hidden = ref(new Set())

onMounted(async () => {
  files.value = (await gql('{ attachment(order_by: {created_at: desc}, limit: 200) { id name size uploader_name created_at submission { id no app { key name } } } }')).attachment
})

// Loại tài liệu suy ra từ tên tệp.
const KINDS = [['invoice', /hoa[-_ ]?don|invoice/i], ['voucher', /chung[-_ ]?tu|voucher/i], ['form', /bieu[-_ ]?mau|form/i]]
const kindOf = (f) => KINDS.find(([, re]) => re.test(f.name))?.[0] ?? 'other'

const appItems = computed(() => {
  const apps = new Map((files.value ?? []).map((f) => [f.submission.app.key, f.submission.app]))
  return [{ key: 'all', label: t('home.filter.all') }, ...[...apps].map(([key, a]) => ({ key, label: shortName(a) }))]
})
const COLS = ['type', 'ref', 'category', 'by', 'when', 'size']
const colItems = COLS.map((key) => ({ key, label: t(`doc.col.${key}`) }))
const toggle = (key) => { const next = new Set(hidden.value); if (next.has(key)) next.delete(key); else next.add(key); hidden.value = next }
const show = (key) => !hidden.value.has(key)

const shown = computed(() => (files.value ?? []).filter((f) =>
  (app.value === 'all' || f.submission.app.key === app.value) &&
  `${f.name} ${f.uploader_name} ${f.submission.app.name}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const stats = computed(() => {
  const all = files.value ?? []
  return [
    [t('doc.kpi.total'), all.length],
    [t('doc.kpi.invoice'), all.filter((f) => ['invoice', 'voucher'].includes(kindOf(f))).length],
    [t('doc.kpi.form'), all.filter((f) => kindOf(f) === 'form').length],
    [t('doc.kpi.size'), formatSize(all.reduce((n, f) => n + f.size, 0))],
  ]
})
const save = (file) => downloadFile(file).catch((err) => toast(err.message, false))
const OUTLINE = 'btn-outline h-8'
</script>

<template>
  <div class="page-head">
    <h1 class="page-title">{{ t('doc.title') }}</h1>
    <RouterLink to="/gui" class="btn-cta"><Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('doc.upload') }}</RouterLink>
  </div>

  <p v-if="files === null" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
  <div v-else-if="files.length === 0" class="panel mt-6 px-4 py-5 text-pencil">
    {{ t('doc.none') }}
    <RouterLink to="/gui" class="mt-3 block font-medium text-pen hover:underline">{{ t('doc.firstFile') }}</RouterLink>
  </div>
  <template v-else>
    <div class="mt-5 flex flex-wrap items-center gap-2">
      <Menu :items="appItems" :selected="app" :trigger-class="OUTLINE" @select="app = $event"><Funnel :size="14" :stroke-width="1.75" aria-hidden="true" />{{ t('home.filter') }}<ChevronDown :size="14" :stroke-width="1.75" aria-hidden="true" /></Menu>
      <Menu :items="colItems" :trigger-class="OUTLINE" @select="toggle">{{ t('doc.cols') }}<ChevronDown :size="14" :stroke-width="1.75" aria-hidden="true" /></Menu>
      <label class="relative">
        <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
        <input id="doc-search" v-model="query" type="search" class="search" :placeholder="t('board.search')" :aria-label="t('doc.find')">
      </label>
    </div>

    <div class="panel mt-4 grid grid-cols-2 divide-line sm:grid-cols-4 sm:divide-x">
      <div v-for="[label, value] in stats" :key="label" class="px-6 pb-4 pt-[18px]">
        <p class="text-[13px] text-zinc-600 dark:text-zinc-400">{{ label }}</p>
        <p class="mt-1.5 text-[28px] font-semibold leading-tight tabular-nums">{{ value }}</p>
      </div>
    </div>

    <div class="panel mt-4 overflow-x-auto">
      <table class="w-full border-collapse text-[13.5px] text-zinc-600 dark:text-zinc-400">
        <thead>
          <tr class="bg-zinc-100/70 text-left text-[13px] text-pencil dark:bg-white/[0.03]">
            <th class="px-6 py-3 font-normal">{{ t('doc.col.name') }}</th>
            <th v-for="c in COLS" v-show="show(c)" :key="c" class="px-4 py-3 font-normal">{{ t(`doc.col.${c}`) }}</th>
            <th class="px-5"><span class="sr-only">{{ t('doc.col.action') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="f in shown" :key="f.id" class="h-14 border-t border-line">
            <td class="px-6 whitespace-nowrap">
              <button class="inline-flex items-center gap-2.5 font-medium text-emerald-700 hover:underline dark:text-emerald-400" :aria-label="t('doc.downloadAria', { name: f.name })" @click="save(f)"><File :size="16" :stroke-width="1.5" class="text-zinc-400" aria-hidden="true" />{{ f.name }}</button>
            </td>
            <td v-show="show('type')" class="px-4 whitespace-nowrap">{{ t(`doc.kind.${kindOf(f)}`) }}</td>
            <td v-show="show('ref')" class="px-4 whitespace-nowrap"><RouterLink :to="`/ho-so/${f.submission.id}`" class="font-medium text-emerald-700 hover:underline dark:text-emerald-400">#{{ f.submission.no }} {{ f.submission.app.name }}</RouterLink></td>
            <td v-show="show('category')" class="px-4"><span class="tag !rounded-full" :class="TAG[f.submission.app.key] ?? 'tag-zinc'">{{ shortName(f.submission.app) }}</span></td>
            <td v-show="show('by')" class="px-4 whitespace-nowrap">{{ f.uploader_name }}</td>
            <td v-show="show('when')" class="px-4 whitespace-nowrap text-pencil">{{ ago(f.created_at) }}</td>
            <td v-show="show('size')" class="px-4 whitespace-nowrap text-pencil tabular-nums">{{ formatSize(f.size) }}</td>
            <td class="px-5 text-right whitespace-nowrap">
              <button class="btn-icon !h-7 !w-7" :aria-label="t('doc.downloadAria', { name: f.name })" @click="save(f)"><Download :size="14" :stroke-width="1.75" aria-hidden="true" /></button>
              <RouterLink :to="`/ho-so/${f.submission.id}`" class="btn-icon !h-7 !w-7" :aria-label="t('cal.open')"><EllipsisVertical :size="14" :stroke-width="1.75" aria-hidden="true" /></RouterLink>
            </td>
          </tr>
          <tr v-if="!shown.length" class="border-t border-line"><td colspan="9" class="px-5 py-3 text-pencil">{{ t('doc.noMatch', { q: query }) }}</td></tr>
        </tbody>
      </table>
    </div>
  </template>
</template>
