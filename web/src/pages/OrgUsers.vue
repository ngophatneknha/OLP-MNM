<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Quản trị người dùng của tổ chức (chỉ giám đốc): xem, thêm, khóa và mở lại tài khoản trong chính tổ chức của mình.
Khóa tài khoản phải gõ lại đúng tên đăng nhập, như xóa kho trên GitHub: bấm nhầm một nút không được làm ai mất quyền vào.
Giám đốc tự khóa được mình, sau cảnh báo rõ hơn (nhất là khi là giám đốc duy nhất còn hoạt động), rồi bị đăng xuất.
-->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Plus, Search } from 'lucide-vue-next'
import { auth, getJson, postJson, toast, logout, initials, ROLE_LABEL } from '../lib.js'
import { t } from '../i18n.js'

const users = ref(null)
const form = reactive({ username: '', name: '', role: 'staff', password: '' })
const busy = ref(false)
const ROLES = ['staff', 'manager', 'accountant', 'director']
const dialog = ref(null)
const addDialog = ref(null)
const query = ref('')
const chip = ref('all')
const CHIPS = [{ key: 'all' }, { key: 'manage', roles: ['manager', 'director'] }, { key: 'accountant', roles: ['accountant'] }, { key: 'staff', roles: ['staff'] }]
const ROLE_TAG = { staff: 'tag-zinc', manager: 'tag-sky', accountant: 'tag-amber', director: 'tag-emerald' }
const shown = computed(() => (users.value ?? []).filter((u) => {
  const roles = CHIPS.find((c) => c.key === chip.value).roles
  return (!roles || roles.includes(u.role)) && `${u.name} ${u.username}`.toLowerCase().includes(query.value.trim().toLowerCase())
}))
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
    addDialog.value.close()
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
  <div class="page-head">
    <h1 class="page-title">{{ t('org.title') }}</h1>
    <button type="button" class="btn-cta" @click="addDialog.showModal()"><Plus :size="14" :stroke-width="2" aria-hidden="true" />{{ t('org.add') }}</button>
  </div>

  <div class="mt-5 flex flex-wrap items-center gap-2">
    <button
v-for="c in CHIPS" :key="c.key" type="button" class="h-7 rounded-full border px-3 text-[13px] font-medium transition-colors"
      :class="chip === c.key ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400' : 'border-line bg-surface text-pencil hover:text-ink'" @click="chip = c.key">
{{ t(`org.chip.${c.key}`) }}{{ c.key === 'all' ? ` (${(users ?? []).length})` : '' }}
</button>
    <label class="relative ml-auto">
      <Search :size="14" :stroke-width="1.75" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-pencil" aria-hidden="true" />
      <input v-model="query" type="search" class="search" :placeholder="t('board.search')" :aria-label="t('board.search')">
    </label>
  </div>

  <p v-if="users === null" class="mt-6 text-pencil">{{ t('common.loading') }}</p>
  <div v-else class="panel mt-4 overflow-x-auto">
    <table class="w-full border-collapse text-sm">
      <thead>
        <tr class="text-left text-[12.5px] text-pencil">
          <th class="px-5 py-2.5 font-normal">{{ t('org.col.member') }}</th>
          <th class="px-4 py-2.5 font-normal">{{ t('org.col.role') }}</th>
          <th class="px-4 py-2.5 font-normal">{{ t('org.col.scope') }}</th>
          <th class="px-4 py-2.5 font-normal">{{ t('org.col.status') }}</th>
          <th class="px-5 py-2.5 text-right font-normal">{{ t('org.col.action') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="u in shown" :key="u.id" class="h-14 border-t border-line">
          <td class="px-5">
            <span class="flex items-center gap-2.5">
              <span class="avatar" aria-hidden="true">{{ initials(u.name) }}</span>
              <span class="leading-tight"><span class="block font-medium">{{ u.name }}</span><span class="num block text-xs text-pencil">@{{ u.username }}</span></span>
            </span>
          </td>
          <td class="px-4"><span class="tag" :class="ROLE_TAG[u.role]">{{ ROLE_LABEL[u.role] }}</span></td>
          <td class="px-4 text-pencil">{{ t(`org.scope.${u.role}`) }}</td>
          <td class="px-4 whitespace-nowrap"><span class="inline-flex items-center gap-1.5 font-medium" :class="u.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600/90 dark:text-rose-400/90'"><span class="size-1.5 rounded-full bg-current" aria-hidden="true" />{{ t(u.enabled ? 'org.on' : 'org.off') }}</span></td>
          <td class="px-5 text-right whitespace-nowrap">
            <span v-if="u.id === auth.userId" class="mr-2 text-pencil">{{ t('org.you') }}</span>
            <button v-if="u.enabled" class="btn-outline" @click="askLock(u)">{{ t('org.disable') }}</button>
            <button v-else class="btn-outline" @click="enable(u)">{{ t('org.enable') }}</button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <dialog ref="addDialog" class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl bg-surface p-0 text-ink">
    <form class="grid gap-3 p-5 sm:grid-cols-2" @submit.prevent="add">
      <label class="block text-sm">{{ t('org.username') }}<input v-model="form.username" required class="input mt-1" autocomplete="off" /></label>
      <label class="block text-sm">{{ t('org.name') }}<input v-model="form.name" required class="input mt-1" /></label>
      <label class="block text-sm">{{ t('org.role') }}
        <select v-model="form.role" class="input mt-1"><option v-for="r in ROLES" :key="r" :value="r">{{ ROLE_LABEL[r] }}</option></select>
      </label>
      <label class="block text-sm">{{ t('org.password') }}<input v-model="form.password" type="password" minlength="8" required class="input mt-1" autocomplete="new-password" /></label>
      <div class="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
        <p v-if="addError" class="mr-auto text-sm text-rose-600/90 dark:text-rose-400/90" role="alert">{{ addError }}</p>
        <button type="button" class="btn-quiet" @click="addDialog.close()">{{ t('org.cancel') }}</button>
        <button class="btn-primary" :disabled="busy">{{ t('org.add') }}</button>
      </div>
    </form>
  </dialog>

  <dialog ref="dialog" class="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-surface p-0 text-ink">
    <form v-if="target" class="p-5" @submit.prevent="lock">
      <h2 class="section-title">{{ isSelf ? t('org.lockSelfTitle') : t('org.lockTitle', { name: target.name }) }}</h2>
      <p class="mt-3 text-sm">{{ isSelf ? t('org.lockSelfWarn') : t('org.lockWarn', { name: target.name }) }}</p>
      <p v-if="isSelf && lastDirector" class="mt-3 rounded-xl bg-seal-wash p-3 text-sm text-seal" role="alert">{{ t('org.lockLastDirector') }}</p>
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
