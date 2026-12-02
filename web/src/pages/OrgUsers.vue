<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Quản trị người dùng của tổ chức (chỉ giám đốc): xem, thêm, khóa và mở lại tài khoản trong chính tổ chức của mình.
Khóa tài khoản phải gõ lại đúng tên đăng nhập, như xóa kho trên GitHub: bấm nhầm một nút không được làm ai mất quyền vào.
Giám đốc tự khóa được mình, sau cảnh báo rõ hơn (nhất là khi là giám đốc duy nhất còn hoạt động), rồi bị đăng xuất.
-->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { auth, getJson, postJson, toast, logout, ROLE_LABEL } from '../lib.js'
import { t } from '../i18n.js'

const users = ref(null)
const form = reactive({ username: '', name: '', role: 'staff', password: '' })
const busy = ref(false)
const ROLES = ['staff', 'manager', 'accountant', 'director']
const dialog = ref(null)
const target = ref(null)
const typed = ref('')
const lockError = ref('')
const addError = ref('') // lỗi cần người dùng sửa thì nằm cạnh nút, không tự biến mất; dữ liệu đã nhập giữ nguyên
const isSelf = computed(() => target.value?.id === auth.userId)
const lastDirector = computed(() => (users.value ?? []).filter((u) => u.role === 'director' && u.enabled).length <= 1)

async function load() {
  try { users.value = await getJson('/orgs/users') } catch (err) { users.value = []; toast(err.message, false) }
}
onMounted(load)

async function add() {
  busy.value = true
  addError.value = ''
  try {
    await postJson('/orgs/users', { ...form })
    toast(t('org.added', { name: form.username }))
    Object.assign(form, { username: '', name: '', role: 'staff', password: '' })
    await load()
  } catch (err) { addError.value = err.message } finally { busy.value = false }
}
async function enable(u) {
  try { await postJson(`/orgs/users/${u.id}/enable`, {}); await load() } catch (err) { toast(err.message, false) }
}
function askLock(u) {
  target.value = u
  typed.value = ''
  lockError.value = ''
  dialog.value.showModal()
}
async function lock() {
  if (typed.value !== target.value.username) return
  busy.value = true
  try {
    await postJson(`/orgs/users/${target.value.id}/disable`, { confirm: typed.value })
    dialog.value.close()
    if (isSelf.value) return logout()
    toast(t('org.locked', { name: target.value.name }))
    await load()
  } catch (err) { lockError.value = t('org.lockFail', { err: err.message }) } finally { busy.value = false }
}
</script>

<template>
  <h1 class="font-serif text-2xl font-bold">{{ t('org.title') }}</h1>
  <p class="hint">{{ t('org.hint', { org: auth.orgName }) }}</p>

  <form class="panel mt-4 grid max-w-3xl gap-3 p-4 sm:grid-cols-2" @submit.prevent="add">
    <label class="block text-sm">{{ t('org.username') }}<input v-model="form.username" required class="input mt-1" autocomplete="off" /></label>
    <label class="block text-sm">{{ t('org.name') }}<input v-model="form.name" required class="input mt-1" /></label>
    <label class="block text-sm">{{ t('org.role') }}
      <select v-model="form.role" class="input mt-1"><option v-for="r in ROLES" :key="r" :value="r">{{ ROLE_LABEL[r] }}</option></select>
    </label>
    <label class="block text-sm">{{ t('org.password') }}<input v-model="form.password" type="password" minlength="8" required class="input mt-1" autocomplete="new-password" /></label>
    <div class="sm:col-span-2">
      <button class="btn-primary" :disabled="busy">{{ t('org.add') }}</button> <span class="hint">{{ t('org.tempHint') }}</span>
      <p v-if="addError" class="mt-2 text-sm text-seal" role="alert">{{ addError }}</p>
    </div>
  </form>

  <p v-if="users === null" class="mt-6 text-pencil">{{ t('common.loading') }}</p>
  <ul v-else class="panel mt-6 max-w-3xl">
    <li v-for="u in users" :key="u.id" class="panel-row items-baseline">
      <span class="min-w-0 flex-1">{{ u.name }} <span class="num text-sm text-pencil">{{ u.username }}</span></span>
      <span class="text-sm text-pencil">{{ ROLE_LABEL[u.role] }}</span>
      <span v-if="u.id === auth.userId" class="text-sm text-pencil">{{ t('org.you') }}</span>
      <button v-if="u.enabled" class="btn-quiet text-sm" @click="askLock(u)">{{ t('org.disable') }}</button>
      <button v-else class="btn-quiet text-sm text-red-700" @click="enable(u)">{{ t('org.enable') }}</button>
    </li>
  </ul>

  <dialog ref="dialog" class="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-ink">
    <form v-if="target" class="p-5" @submit.prevent="lock">
      <h2 class="section-title">{{ isSelf ? t('org.lockSelfTitle') : t('org.lockTitle', { name: target.name }) }}</h2>
      <p class="mt-3 text-sm">{{ isSelf ? t('org.lockSelfWarn') : t('org.lockWarn', { name: target.name }) }}</p>
      <p v-if="isSelf && lastDirector" class="mt-3 rounded-lg bg-seal-wash p-3 text-sm text-seal" role="alert">{{ t('org.lockLastDirector') }}</p>
      <label class="label mt-4" for="lock-confirm">{{ t('org.lockType', { username: target.username }) }}</label>
      <input id="lock-confirm" v-model="typed" class="input" autocomplete="off" spellcheck="false" />
      <p v-if="lockError" class="mt-2 text-sm text-seal" role="alert">{{ lockError }}</p>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn-quiet" @click="dialog.close()">{{ t('org.cancel') }}</button>
        <button class="btn-danger" :disabled="busy || typed !== target.username">{{ t('org.lockBtn') }}</button>
      </div>
    </form>
  </dialog>
</template>
