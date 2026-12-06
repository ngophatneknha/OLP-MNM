<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Các nút hành động trên một hồ sơ đang chờ tôi. Từ chối mở hộp thoại bắt buộc ghi lý do:
đây là quyết định cần dừng lại suy nghĩ, và người gửi cần biết phải sửa gì.
-->
<script setup>
import { ref } from 'vue'
import { Check, X } from 'lucide-vue-next'
import { sendAction, stepOf } from '../lib.js'
import { t } from '../i18n.js'

const props = defineProps({ submission: { type: Object, required: true }, compact: Boolean, icons: Boolean, approveOnly: Boolean }) // compact: Duyệt viền mảnh, Từ chối gom vào nút ×
const THIN = 'inline-flex h-7 items-center rounded-md border border-zinc-200 dark:border-white/10 bg-surface px-2.5 text-[12.5px] font-medium whitespace-nowrap text-ink transition-colors hover:bg-hover disabled:opacity-40'
const emit = defineEmits(['done'])

const busy = ref(false)
const dialog = ref(null)
const reason = ref('')
const error = ref('') // lỗi hiện ngay cạnh nút và không tự biến mất

async function act(action, note) {
  busy.value = true
  error.value = ''
  try {
    await sendAction(props.submission, action, note)
    emit('done')
    return true
  } catch (err) {
    error.value = t('dec.fail', { err: err.message })
    return false
  } finally {
    busy.value = false
  }
}

async function refuse() {
  if (!(await act('reject', reason.value))) return // gửi lỗi thì giữ hộp thoại và lý do đã gõ
  dialog.value.close()
  reason.value = ''
}
</script>

<template>
  <div class="flex flex-wrap gap-2" :class="{ 'justify-end': compact }">
    <div class="flex items-center" :class="compact ? 'gap-1' : 'gap-2'">
      <button v-if="stepOf(submission)?.type === 'task'" :class="compact ? THIN : 'btn-primary btn-sm'" :disabled="busy" @click="act('done')">
        <Check v-if="!compact" :size="16" aria-hidden="true" /> {{ t('dec.done') }}
      </button>
      <template v-else>
        <button v-if="icons" class="btn-icon !h-7 !w-7 border border-line" :disabled="busy" :aria-label="t('dec.approve')" @click="act('approve')"><Check :size="14" :stroke-width="1.75" aria-hidden="true" /></button>
        <button v-else :class="compact ? THIN : 'btn-primary btn-sm'" :disabled="busy" @click="act('approve')"><Check v-if="!compact" :size="16" aria-hidden="true" /> {{ t('dec.approve') }}</button>
        <button v-if="compact && !approveOnly" class="btn-icon !h-7 !w-7 !rounded-md border border-zinc-200 dark:border-white/10" :disabled="busy" :aria-label="t('dec.reject')" @click="dialog.showModal()"><X :size="14" :stroke-width="1.6" aria-hidden="true" /></button>
        <button v-else-if="!compact" class="btn-danger btn-sm" :disabled="busy" @click="dialog.showModal()"><X :size="16" aria-hidden="true" /> {{ t('dec.reject') }}</button>
      </template>
    </div>
    <p v-if="error" class="w-full text-sm text-seal" role="alert">{{ error }}</p>

    <dialog ref="dialog" class="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-surface p-0 text-ink">
      <form class="p-5" @submit.prevent="refuse">
        <h2 class="section-title">{{ t('dec.title', { no: submission.no }) }}</h2>
        <label class="label mt-4" for="reason">{{ t('dec.reasonLabel') }}</label>
        <textarea id="reason" v-model="reason" class="input" rows="3" required minlength="5" />
        <p class="hint">{{ t('dec.hint', { who: submission.submitter_name }) }}</p>
        <p v-if="error" class="mt-2 text-sm text-seal" role="alert">{{ error }}</p>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="btn-quiet" @click="dialog.close()">{{ t('dec.back') }}</button>
          <button class="btn-danger" :disabled="busy || reason.trim().length < 5">{{ t('dec.rejectBtn') }}</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
