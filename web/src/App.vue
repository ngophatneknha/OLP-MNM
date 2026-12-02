<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->
<script setup>
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Inbox, FilePlus2, FolderOpen, ChartNoAxesColumn, Bot, Workflow, PencilRuler, LogOut, CircleCheck, CircleAlert, Columns3, CalendarDays, MessageCircleQuestion, UserRound, Languages, MapPin, Users, Ellipsis, Database } from 'lucide-vue-next'
import { auth, logout, initials, toasts } from './lib.js'
import { t, i18n, setLang } from './i18n.js'

// Mỗi mục thuộc một không gian của khung H-P-D-I; nhãn hiện cạnh tên để người xem nhận ra kiến trúc.
const items = [
  { to: '/', label: 'nav.home', icon: Inbox, space: 'H' },
  { to: '/bang', label: 'nav.board', icon: Columns3, space: 'H' },
  { to: '/lich', label: 'nav.calendar', icon: CalendarDays, space: 'H' },
  { to: '/tai-lieu', label: 'nav.docs', icon: FolderOpen, space: 'H' },
  { to: '/ca-nhan', label: 'nav.profile', icon: UserRound, space: 'H' },
  { to: '/to-chuc', label: 'nav.org', icon: Users, space: 'H', role: 'director' },
  { to: '/gui', label: 'nav.submit', icon: FilePlus2, space: 'P' },
  { to: '/quy-trinh', label: 'nav.processes', icon: Workflow, space: 'P' },
  { to: '/soan', label: 'nav.builder', icon: PencilRuler, space: 'P', role: 'manager' },
  { to: '/so-lieu', label: 'nav.stats', icon: ChartNoAxesColumn, space: 'D', roles: ['manager', 'director'] },
  { to: '/ban-do', label: 'nav.map', icon: MapPin, space: 'D', roles: ['manager', 'director'] },
  { to: '/du-lieu', label: 'nav.data', icon: Database, space: 'D', role: 'director' },
  { to: '/hoi-dap', label: 'nav.ask', icon: MessageCircleQuestion, space: 'I' },
  { to: '/tro-ly', label: 'nav.assistant', icon: Bot, space: 'I', roles: ['manager', 'director'] },
].filter((item) => (!item.role || auth.role === item.role) && (!item.roles || item.roles.includes(auth.role)))
// Trên điện thoại thanh dưới chỉ giữ 4 việc hằng ngày, theo thứ tự này; các mục còn lại nằm trong "Thêm".
const PHONE = ['/', '/gui', '/bang', '/ca-nhan']
const ORDER = ['max-md:order-1', 'max-md:order-2', 'max-md:order-3', 'max-md:order-4'] // viết đủ tên lớp để Tailwind sinh ra
const phoneClass = (to) => (PHONE.includes(to) ? ORDER[PHONE.indexOf(to)] : 'max-md:hidden')
const moreItems = items.filter((item) => !PHONE.includes(item.to))
const more = ref(false)
const route = useRoute()
watch(() => route.path, () => { more.value = false })
const active = (to, path) => (to === '/' ? path === '/' || path.startsWith('/ho-so') : path.startsWith(to))
</script>

<template>
  <div class="min-h-screen md:flex">
    <a href="#main" class="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-3 focus:py-2">{{ t('nav.skip') }}</a>

    <!-- Thanh điều hướng kính mờ: thanh bên sáng như iPadOS trên màn hình rộng, thanh tab dưới đáy trên điện thoại. -->
    <aside class="glass fixed inset-x-0 bottom-0 z-30 border-t border-black/10 pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:bottom-auto md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col md:overflow-y-auto md:border-r md:border-t-0 md:bg-[#f9f9fb]/80 md:pb-0">
      <div class="hidden items-center gap-3 px-5 pb-3 pt-6 md:flex">
        <div class="grid h-10 w-10 place-items-center rounded-[11px] bg-gradient-to-b from-[#2f8cff] to-pen font-serif text-sm font-bold text-white shadow-[0_2px_6px_rgb(0_102_204_/_0.35),inset_0_1px_0_rgb(255_255_255_/_0.25)]">DX</div>
        <div class="leading-tight">
          <div class="font-semibold">DX-Lab</div>
          <div class="text-xs text-pencil">Project Hub</div>
        </div>
      </div>

      <nav class="flex md:flex-col md:gap-0.5 md:px-3 md:pb-3" :aria-label="t('nav.main')">
        <template v-for="(item, i) in items" :key="item.to">
        <div v-if="!i || items[i - 1].space !== item.space" class="hidden px-3 pb-1 pt-4 text-xs font-semibold text-pencil md:block">{{ item.space }} · {{ t(`space.${item.space}`) }}</div>
        <RouterLink
          :to="item.to"
          class="group flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-[0.6875rem] font-medium text-pencil transition-colors md:flex-none md:flex-row md:gap-3 md:rounded-[10px] md:px-3 md:py-2 md:text-sm md:font-normal md:text-ink md:hover:bg-black/5"
          :class="[phoneClass(item.to), { '!text-pen md:!bg-pen md:font-medium md:!text-white md:shadow-[0_1px_3px_rgb(0_102_204_/_0.3)]': active(item.to, $route.path) }]"
        >
          <component :is="item.icon" :size="20" :class="active(item.to, $route.path) ? '' : 'md:text-pen'" aria-hidden="true" />
          <span class="max-w-full truncate md:max-w-none md:flex-1">{{ t(item.label) }}</span>
        </RouterLink>
        </template>
        <button
          type="button"
          class="flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-[0.6875rem] font-medium text-pencil max-md:order-5 md:hidden"
          :class="{ '!text-pen': more || moreItems.some((item) => active(item.to, $route.path)) }"
          :aria-expanded="more" aria-controls="more-menu" @click="more = !more"
        >
          <Ellipsis :size="20" aria-hidden="true" />
          <span>{{ t('nav.more') }}</span>
        </button>
      </nav>

      <div v-if="more" id="more-menu" class="absolute bg-[#f9f9fb]/[0.97] inset-x-2 bottom-full mb-2 grid grid-cols-3 gap-1 rounded-2xl p-2 shadow-[0_12px_40px_rgb(0_0_0_/_0.18)] ring-1 ring-black/5 md:hidden" @keydown.esc="more = false">
        <RouterLink
          v-for="item in moreItems" :key="item.to" :to="item.to"
          class="flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-center text-xs text-ink hover:bg-black/5"
          :class="{ 'bg-pen-wash font-medium !text-pen': active(item.to, $route.path) }"
        >
          <component :is="item.icon" :size="20" class="text-pen" aria-hidden="true" />
          {{ t(item.label) }}
        </RouterLink>
        <button type="button" class="flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-xs text-ink hover:bg-black/5" @click="setLang(i18n.lang === 'vi' ? 'en' : 'vi')">
          <Languages :size="20" class="text-pen" aria-hidden="true" />
          {{ t('nav.language') }}
        </button>
      </div>

      <div class="mt-auto hidden items-center gap-3 border-t border-black/5 px-4 py-4 md:flex">
        <span class="avatar">{{ initials(auth.name) }}</span>
        <div class="min-w-0 flex-1 leading-tight">
          <div class="break-words text-sm font-medium">{{ auth.name }}</div>
          <div class="text-xs text-pencil">{{ t(`role.${auth.role}`) }}</div>
          <div v-if="auth.orgName" class="break-words text-xs text-pencil">{{ auth.orgName }}</div>
        </div>
        <button class="btn-icon" :aria-label="t('nav.language')" :title="t('nav.language')" @click="setLang(i18n.lang === 'vi' ? 'en' : 'vi')">
          <Languages :size="18" aria-hidden="true" /><span class="sr-only">{{ i18n.lang }}</span>
        </button>
        <button class="btn-icon" :aria-label="t('nav.logout')" :title="t('nav.logout')" @click="logout">
          <LogOut :size="18" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <div class="min-w-0 flex-1 pb-24 md:pb-0">
      <header class="glass sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-black/5 px-4 py-2.5 md:hidden">
        <div class="flex items-center gap-2 font-semibold">
          <span class="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-b from-[#2f8cff] to-pen font-serif text-[0.625rem] font-bold text-white" aria-hidden="true">DX</span>
          DX-Lab
        </div>
        <div class="flex items-center gap-1 text-sm">
          <span class="text-pencil">{{ auth.name }}, {{ t(`role.${auth.role}`) }}</span>
          <button class="btn-icon" :aria-label="t('nav.logout')" @click="logout"><LogOut :size="18" aria-hidden="true" /></button>
        </div>
      </header>
      <main id="main" class="mx-auto max-w-7xl px-4 py-6 md:px-10 md:py-8">
        <RouterView v-slot="{ Component }"><component :is="Component" class="fade-up" /></RouterView>
      </main>
    </div>

    <div class="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex flex-col items-center gap-2 px-4 md:bottom-6" role="status" aria-live="polite">
      <div
        v-for="item in toasts" :key="item.id"
        class="pointer-events-auto flex max-w-md items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium text-white shadow-[0_12px_32px_rgb(0_0_0_/_0.22)] backdrop-blur-xl"
        :class="item.ok ? 'bg-ink/90' : 'bg-seal'"
      >
        <component :is="item.ok ? CircleCheck : CircleAlert" :size="18" class="mt-0.5 shrink-0" aria-hidden="true" />
        {{ item.text }}
      </div>
    </div>
  </div>
</template>
