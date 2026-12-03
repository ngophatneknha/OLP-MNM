<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Chuỗi phê duyệt của một quy trình xem trước khi gửi: mỗi bước một dòng, chấm màu theo loại bước (việc thường: vàng; duyệt: xanh dương;
bước có điều kiện: nhạt). `numbered` đánh số thay cho chấm; `start` thêm dòng khởi tạo hồ sơ ở đầu.
-->
<script setup>
import { ROLE_LABEL, conditionText } from '../lib.js'
import { t } from '../i18n.js'

const props = defineProps({ spec: { type: Object, required: true }, numbered: Boolean, start: Boolean })
const tone = (step, i) => (step.when ? 'bg-emerald-200 dark:bg-emerald-500/30' : step.type === 'task' ? 'bg-amber-500' : ['bg-sky-500', 'bg-emerald-500'][i % 2])
const items = () => props.spec.steps.map((s, i) => ({ ...s, tone: tone(s, i), cond: conditionText(props.spec, s) }))
</script>

<template>
  <ol class="flex flex-col gap-2.5">
    <li v-if="start" class="flex items-center gap-3">
      <span class="size-2.5 shrink-0 rounded-full bg-emerald-600" aria-hidden="true" />
      <div class="card flex-1 px-3 py-2 leading-tight shadow-none"><p class="font-medium">{{ t('chain.start') }}</p><p class="text-xs text-pencil">{{ ROLE_LABEL.staff }}</p></div>
    </li>
    <li v-for="(s, i) in items()" :key="s.key" class="flex items-center gap-3" :class="s.when && !numbered ? 'opacity-60' : ''">
      <span v-if="numbered" class="grid size-[22px] shrink-0 place-items-center rounded-full text-xs font-semibold text-white" :class="s.tone">{{ i + 1 }}</span>
      <span v-else class="size-2.5 shrink-0 rounded-full" :class="s.tone" aria-hidden="true" />
      <div class="min-w-0 flex-1 leading-tight" :class="numbered ? '' : 'card px-3 py-2 shadow-none'">
        <p class="font-medium">{{ s.name }}</p>
        <p class="text-xs text-pencil">{{ ROLE_LABEL[s.role] ?? s.role }}{{ numbered ? ` • ${t(s.type === 'task' ? 'chain.task' : 'chain.sign')}` : '' }}{{ !numbered && s.cond ? ` • ${t('chain.cond', { c: s.cond })}` : '' }}</p>
        <p v-if="numbered && s.cond" class="mt-1"><span class="tag tag-zinc">{{ t('chain.cond', { c: s.cond }) }}</span></p>
      </div>
    </li>
  </ol>
</template>
