<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Nút mở danh sách chọn nhỏ: mục có `to` là liên kết, mục còn lại phát `select` với khóa của mục; đóng khi bấm ra ngoài hoặc nhấn Esc.
-->
<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { Check } from 'lucide-vue-next'

defineProps({ items: { type: Array, required: true }, selected: { type: String, default: '' }, triggerClass: { type: String, default: '' } })
const emit = defineEmits(['select'])

const open = ref(false)
const root = ref(null)
const away = (e) => { if (!root.value?.contains(e.target)) open.value = false }
onMounted(() => document.addEventListener('click', away))
onUnmounted(() => document.removeEventListener('click', away))
const ITEM = 'flex h-8 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-sm whitespace-nowrap hover:bg-hover'
</script>

<template>
  <div ref="root" class="relative" @keydown.esc="open = false">
    <button type="button" :class="triggerClass" aria-haspopup="menu" :aria-expanded="open" @click="open = !open"><slot /></button>
    <div v-if="open" role="menu" class="absolute right-0 top-full z-30 mt-1.5 min-w-44 rounded-xl border border-line bg-surface p-1 shadow-[0_12px_32px_rgb(0_0_0_/_0.12)]">
      <template v-for="item in items" :key="item.key">
        <RouterLink v-if="item.to" role="menuitem" :to="item.to" :class="ITEM" @click="open = false">{{ item.label }}</RouterLink>
        <button v-else type="button" role="menuitem" :class="ITEM" @click="open = false; emit('select', item.key)">
          {{ item.label }}<Check v-if="item.key === selected" :size="14" :stroke-width="2" class="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        </button>
      </template>
    </div>
  </div>
</template>
