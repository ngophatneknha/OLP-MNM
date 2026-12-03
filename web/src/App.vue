<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Khung ứng dụng: thanh bên 240px thu gọn được (4 trụ H-P-D-I), thanh trên 52px (đường dẫn, Sáng / Tối, ngôn ngữ, người dùng),
vùng làm việc. Điện thoại: thanh tab dưới đáy thay cho thanh bên.
-->
<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Inbox, FilePlus2, FolderOpen, ChartNoAxesColumn, Bot, Workflow, PencilRuler, LogOut, CircleCheck, CircleAlert, Columns3, CalendarDays, MessageCircleQuestion, UserRound, MapPin, Users, Ellipsis, Database, PanelLeftClose, PanelLeftOpen, Languages } from 'lucide-vue-next'
import { auth, logout, initials, toasts } from './lib.js'
import { t, i18n, setLang } from './i18n.js'
import ThemeToggle from './components/ThemeToggle.vue'
import QuickSearch from './components/QuickSearch.vue'

// Mỗi mục thuộc một trụ của khung H-P-D-I; tên trụ làm đầu nhóm trong thanh bên.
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
const menu = ref(false)
const route = useRoute()
watch(() => route.path, () => { more.value = false; menu.value = false })
const active = (to, path) => (to === '/' ? path === '/' || path.startsWith('/ho-so') : path.startsWith(to))
const current = computed(() => items.find((item) => active(item.to, route.path)))

// Thanh bên thu gọn còn cột biểu tượng; trạng thái nhớ ở trình duyệt.
let saved = false
try { saved = localStorage.getItem('sidebar') === 'closed' } catch { /* chặn lưu trữ: mặc định mở */ }
const closed = ref(saved)
const fold = () => {
  closed.value = !closed.value
  try { localStorage.setItem('sidebar', closed.value ? 'closed' : 'open') } catch { /* không lưu được thì thôi */ }
}

const account = ref(null)
const away = (event) => { if (account.value && !account.value.contains(event.target)) menu.value = false }
onMounted(() => document.addEventListener('click', away))
onUnmounted(() => document.removeEventListener('click', away))
</script>

<template>
  <div class="min-h-screen md:flex">
    <a href="#main" class="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">{{ t('nav.skip') }}</a>

    <!-- Thanh bên trên màn hình rộng; thanh tab dưới đáy trên điện thoại. -->
    <aside
      class="glass fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:bottom-auto md:flex md:h-screen md:shrink-0 md:flex-col md:overflow-y-auto md:border-r md:border-t-0 md:bg-rail md:pb-0 md:backdrop-blur-none"
      :class="closed ? 'md:w-14' : 'md:w-60'"
    >
      <div class="hidden h-[52px] shrink-0 items-center gap-2 px-3.5 md:flex" :class="{ 'justify-center !px-0': closed }">
        <span class="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-ink font-serif text-[0.625rem] font-bold text-on-ink" aria-hidden="true">DX</span>
        <span v-if="!closed" class="font-semibold tracking-tight">DX-OS</span>
      </div>

      <nav class="flex md:flex-col md:gap-0.5 md:px-2 md:pb-3" :aria-label="t('nav.main')">
        <template v-for="(item, i) in items" :key="item.to">
          <div v-if="(!i || items[i - 1].space !== item.space) && !closed" class="hidden px-2.5 pb-1 pt-4 text-xs font-medium text-pencil md:block">{{ item.space }} · {{ t(`space.${item.space}`) }}</div>
          <div v-else-if="!i || items[i - 1].space !== item.space" class="mx-2 mt-3 hidden border-t border-line pb-1 md:block" aria-hidden="true" />
          <RouterLink
            :to="item.to"
            class="group relative flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-[0.6875rem] font-medium text-pencil transition-colors md:h-[34px] md:flex-none md:flex-row md:gap-2.5 md:rounded-lg md:px-2.5 md:py-0 md:text-sm md:font-normal md:hover:bg-hover md:hover:text-ink"
            :class="[phoneClass(item.to), closed ? 'md:justify-center' : '', { '!text-pen md:bg-selected md:font-medium md:!text-ink': active(item.to, $route.path) }]"
          >
            <span v-if="active(item.to, $route.path)" class="absolute left-0 top-2 bottom-2 hidden w-[3px] rounded-full bg-zinc-900 md:block dark:bg-white" aria-hidden="true" />
            <component :is="item.icon" :size="16" :stroke-width="1.75" class="shrink-0 max-md:h-5 max-md:w-5" aria-hidden="true" />
            <span class="max-w-full truncate md:max-w-none md:flex-1" :class="{ 'md:sr-only': closed }">{{ t(item.label) }}</span>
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

      <div v-if="more" id="more-menu" class="absolute inset-x-2 bottom-full mb-2 grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface p-2 shadow-[0_12px_32px_rgb(15_23_42_/_0.12)] md:hidden" @keydown.esc="more = false">
        <RouterLink
          v-for="item in moreItems" :key="item.to" :to="item.to"
          class="flex flex-col items-center gap-1 rounded-lg px-1 py-2.5 text-center text-xs text-ink hover:bg-hover"
          :class="{ 'bg-selected font-semibold': active(item.to, $route.path) }"
        >
          <component :is="item.icon" :size="20" class="text-pencil" aria-hidden="true" />
          {{ t(item.label) }}
        </RouterLink>
      </div>

      <button type="button" class="btn-icon mx-2 mb-2 mt-auto hidden md:inline-grid" :class="closed ? 'self-center' : 'self-end'" :aria-label="t('nav.main')" :aria-expanded="!closed" @click="fold">
        <component :is="closed ? PanelLeftOpen : PanelLeftClose" :size="16" :stroke-width="1.75" aria-hidden="true" />
      </button>
    </aside>

    <div class="min-w-0 flex-1 pb-24 md:pb-0">
      <header class="glass sticky top-0 z-20 flex h-[52px] items-center justify-between gap-3 border-b border-line px-4 md:px-6">
        <div class="flex min-w-0 flex-1 items-center gap-6">
          <div class="flex min-w-0 items-center gap-2 font-semibold md:hidden">
            <span class="grid h-6 w-6 place-items-center rounded-md bg-ink font-serif text-[0.625rem] font-bold text-on-ink" aria-hidden="true">DX</span>
            DX-OS
          </div>
          <nav v-if="current" class="hidden min-w-0 items-center gap-1.5 text-sm text-pencil md:flex" aria-label="breadcrumb">
            <span>DX-OS</span><span aria-hidden="true">/</span>
            <span>{{ t(`space.${current.space}`) }}</span><span aria-hidden="true">/</span>
            <span class="truncate font-medium text-ink" aria-current="page">{{ t(current.label) }}</span>
          </nav>
          <QuickSearch :items="items" />
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <ThemeToggle />
          <button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-pencil hover:text-ink" :aria-label="t('nav.language')" @click="setLang(i18n.lang === 'vi' ? 'en' : 'vi')">
            <Languages :size="16" :stroke-width="1.75" class="md:hidden" aria-hidden="true" />
            <span class="max-md:sr-only">{{ t('nav.langName') }}</span>
          </button>
          <div ref="account" class="relative">
            <button type="button" class="avatar" :aria-label="auth.name" :aria-expanded="menu" @click="menu = !menu">{{ initials(auth.name) }}</button>
            <div v-if="menu" class="absolute right-0 top-full z-40 mt-2 w-60 rounded-xl border border-line bg-surface p-1 shadow-[0_12px_32px_rgb(15_23_42_/_0.12)]" @keydown.esc="menu = false">
              <div class="px-3 py-2 leading-tight">
                <div class="break-words text-sm font-medium">{{ auth.name }}</div>
                <div class="text-xs text-pencil">{{ t(`role.${auth.role}`) }}</div>
                <div v-if="auth.orgName" class="break-words text-xs text-pencil">{{ auth.orgName }}</div>
              </div>
              <button type="button" class="flex h-[34px] w-full items-center gap-2.5 rounded-lg border-t border-line px-3 text-sm text-pencil hover:bg-hover hover:text-ink" @click="logout">
                <LogOut :size="16" :stroke-width="1.75" aria-hidden="true" />{{ t('nav.logout') }}
              </button>
            </div>
          </div>
        </div>
      </header>
      <main id="main" class="mx-auto max-w-7xl p-6 lg:p-8">
        <RouterView v-slot="{ Component }"><component :is="Component" class="fade-up" /></RouterView>
      </main>
    </div>

    <div class="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex flex-col items-center gap-2 px-4 md:bottom-6" role="status" aria-live="polite">
      <div
        v-for="item in toasts" :key="item.id"
        class="pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-4 py-3 text-sm font-medium shadow-[0_12px_32px_rgb(15_23_42_/_0.2)]"
        :class="item.ok ? 'bg-ink text-on-ink' : 'bg-seal text-white'"
      >
        <component :is="item.ok ? CircleCheck : CircleAlert" :size="18" class="mt-0.5 shrink-0" aria-hidden="true" />
        {{ item.text }}
      </div>
    </div>
  </div>
</template>
