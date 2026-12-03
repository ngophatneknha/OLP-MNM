<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Tài liệu (không gian [H]): mọi tệp đính kèm mà tôi được phép xem, gom về một chỗ.
-->
<script setup>
import { t } from '../i18n.js'
import { computed, onMounted, ref } from 'vue'
import { Download, Plus, Search } from 'lucide-vue-next'
import { gql, downloadFile, formatSize, ago, toast } from '../lib.js'

const files = ref(null)
const query = ref('')

onMounted(async () => {
  files.value = (await gql('{ attachment(order_by: {created_at: desc}, limit: 200) { id name size uploader_name created_at submission { id no app { name } } } }')).attachment
})

const shown = computed(() => (files.value ?? []).filter((f) =>
  `${f.name} ${f.uploader_name} ${f.submission.app.name}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const save = (file) => downloadFile(file).catch((err) => toast(err.message, false))
</script>

<template>
  <div class="page-head">
    <h1 class="page-title">{{ t('doc.title') }}</h1>
    <RouterLink to="/gui" class="btn-cta"><Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('home.create') }}</RouterLink>
  </div>

  <p v-if="files === null" class="mt-8 text-pencil">{{ t('common.loading') }}</p>
  <div v-else-if="files.length === 0" class="panel mt-6 px-4 py-5 text-pencil">
    {{ t('doc.none') }}
    <RouterLink to="/gui" class="mt-3 block font-medium text-pen hover:underline">{{ t('doc.firstFile') }}</RouterLink>
  </div>
  <template v-else>
    <div class="toolbar justify-end">
      <label class="relative">
        <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
        <input id="doc-search" v-model="query" type="search" class="search" :aria-label="t('doc.find')">
      </label>
    </div>
    <ul class="mt-4 flex flex-col gap-2.5">
      <li v-for="f in shown" :key="f.id" class="card flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3">
        <div class="min-w-[min(100%,12rem)] flex-1 leading-tight">
          <div class="text-sm font-medium">{{ f.name }}</div>
          <div class="text-xs text-pencil">
            {{ t('doc.uploaded', { who: f.uploader_name, when: ago(f.created_at) }) }}
            <RouterLink :to="`/ho-so/${f.submission.id}`" class="text-pen hover:underline">{{ t('doc.ref', { name: f.submission.app.name, no: f.submission.no }) }}</RouterLink>
          </div>
        </div>
        <span class="num text-xs text-pencil">{{ formatSize(f.size) }}</span>
        <button class="btn-outline" :aria-label="t('doc.downloadAria', { name: f.name })" @click="save(f)"><Download :size="14" aria-hidden="true" /> {{ t('doc.download') }}</button>
      </li>
      <li v-if="!shown.length" class="card px-4 py-3 text-pencil">{{ t('doc.noMatch', { q: query }) }}</li>
    </ul>
  </template>
</template>
