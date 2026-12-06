<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Tìm nhanh toàn cục (⌘K hoặc Ctrl+K): nhảy tới một màn hình hoặc mở ngay biểu mẫu của một loại hồ sơ đã xuất bản.
-->
<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Search, FilePlus2 } from 'lucide-vue-next'
import { gql } from '../lib.js'
import { t } from '../i18n.js'

const props = defineProps({ items: { type: Array, required: true } })
const router = useRouter()
const dialog = ref(null)
const field = ref(null)
const query = ref('')
const pick = ref(0)
const apps = ref([])

const fold = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()
const results = computed(() => {
  const all = [
    ...props.items.map((i) => ({ key: i.to, to: i.to, name: t(i.label), icon: i.icon })),
    ...apps.value.map((a) => ({ key: `app-${a.key}`, to: `/gui/${a.key}`, name: a.name, icon: FilePlus2 })),
  ]
  const q = fold(query.value.trim())
  return q ? all.filter((r) => fold(r.name).includes(q)) : all
})

async function open() {
  query.value = ''
  pick.value = 0
  dialog.value.showModal()
  nextTick(() => field.value?.focus())
  try { apps.value = (await gql('{ app(where: {status: {_eq: "published"}}, order_by: {name: asc}) { key name } }')).app } catch { /* không có danh sách loại hồ sơ thì chỉ tìm màn hình */ }
}
function go(result) {
  if (!result) return
  dialog.value.close()
  router.push(result.to)
}
function move(step) { pick.value = (pick.value + step + results.value.length) % Math.max(results.value.length, 1) }
const hotkey = (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); dialog.value?.open ? dialog.value.close() : open() }
}
onMounted(() => document.addEventListener('keydown', hotkey))
onUnmounted(() => document.removeEventListener('keydown', hotkey))
</script>

<template>
  <button type="button" class="hidden h-8 w-[300px] items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-left text-[13px] text-pencil md:flex" @click="open">
    <Search :size="16" :stroke-width="1.6" aria-hidden="true" />
    <span class="flex-1">{{ t('nav.search') }}</span>
    <kbd class="rounded bg-hover px-1.5 py-px font-sans text-[11px]">⌘K</kbd>
  </button>
  <button type="button" class="btn-icon !h-8 !w-8 md:hidden" :aria-label="t('nav.search')" @click="open"><Search :size="16" :stroke-width="1.75" aria-hidden="true" /></button>

  <dialog ref="dialog" class="m-auto mt-[12vh] w-[min(32rem,calc(100vw-2rem))] rounded-xl p-0" @click.self="dialog.close()">
    <input
      ref="field" v-model="query" class="w-full border-b border-line bg-transparent px-4 py-3 text-sm outline-none" :aria-label="t('nav.search')"
      @input="pick = 0" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="go(results[pick])"
    />
    <ul class="max-h-80 overflow-y-auto p-1" role="listbox">
      <li v-for="(r, i) in results" :key="r.key" role="option" :aria-selected="i === pick">
        <button type="button" class="flex h-[34px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm" :class="i === pick ? 'bg-selected' : 'hover:bg-hover'" @click="go(r)" @mousemove="pick = i">
          <component :is="r.icon" :size="16" :stroke-width="1.75" class="text-pencil" aria-hidden="true" />{{ r.name }}
        </button>
      </li>
    </ul>
  </dialog>
</template>
