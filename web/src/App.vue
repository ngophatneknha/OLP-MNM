<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0

Khung ứng dụng: thanh bên 240px thu gọn được (4 trụ H-P-D-I), thanh trên 52px (đường dẫn, Sáng / Tối, ngôn ngữ, người dùng),
vùng làm việc. Điện thoại: thanh tab dưới đáy thay cho thanh bên.
-->
<script setup>
import { computed, h, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Inbox, FilePlus, Folder, ChartColumn, Bot, PencilRuler, LogOut, CircleCheck, CircleAlert, Columns3, Calendar, MessageCircleQuestion, User, MapPin, Users, Ellipsis, Database, PanelLeft, Languages } from 'lucide-vue-next'
import { auth, crumb, logout, initials, toasts } from './lib.js'
import { t, i18n, setLang } from './i18n.js'
import ThemeToggle from './components/ThemeToggle.vue'
import QuickSearch from './components/QuickSearch.vue'

// Mỗi mục thuộc một trụ của khung H-P-D-I; tên trụ làm đầu nhóm trong thanh bên.
// Biểu tượng Quy trình theo thiết kế (lucide không có đúng hình này).
const Flow = (props) => h('svg', { ...props, width: props.size ?? 16, height: props.size ?? 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': props['stroke-width'] ?? 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
  h('rect', { width: 6, height: 6, x: 3, y: 3, rx: 1 }), h('path', { d: 'M6 9v3a3 3 0 0 0 3 3h5' }), h('circle', { cx: 17, cy: 15, r: 3 }),
])
const items = [
  { to: '/', label: 'nav.home', icon: Inbox, space: 'H' },
  { to: '/bang', label: 'nav.board', icon: Columns3, space: 'H' },
  { to: '/lich', label: 'nav.calendar', icon: Calendar, space: 'H' },
  { to: '/tai-lieu', label: 'nav.docs', icon: Folder, space: 'H' },
  { to: '/ca-nhan', label: 'nav.profile', icon: User, space: 'H' },
  { to: '/to-chuc', label: 'nav.org', icon: Users, space: 'H', role: 'director' },
  { to: '/gui', label: 'nav.submit', icon: FilePlus, space: 'P' },
  { to: '/quy-trinh', label: 'nav.processes', icon: Flow, space: 'P' },
  { to: '/soan', label: 'nav.builder', icon: PencilRuler, space: 'P', role: 'manager' },
  { to: '/so-lieu', label: 'nav.stats', icon: ChartColumn, space: 'D', roles: ['manager', 'director'] },
  { to: '/ban-do', label: 'nav.map', icon: MapPin, space: 'D', roles: ['manager', 'director'] },
  { to: '/du-lieu', label: 'nav.data', icon: Database, space: 'D', role: 'director' },
  { to: '/hoi-dap', label: 'nav.ask', icon: MessageCircleQuestion, space: 'I' },
  { to: '/tro-ly', label: 'nav.assistant', icon: Bot, space: 'I', roles: ['manager', 'director'] },
].filter((item) => (!item.role || auth.role === item.role) && (!item.roles || item.roles.includes(auth.role)))
// Trên điện thoại thanh dưới chỉ giữ 4 việc hằng ngày, theo thứ tự này; các mục còn lại nằm trong "Thêm".
const PHONE = ['/', '/gui', '/bang', '/ca-nhan']
const ORDER = ['max-md:order-1', 'max-md:order-2', 'max-md:order-3', 'max-md:order-4'] // viết đủ tên lớp để Tailwind sinh ra
const phoneClass = (to) => (PHONE.includes(to) ? ORDER[PHONE.indexOf(to)] : 'max-md:hidden')
const groups = ['H', 'P', 'D', 'I'].map((space) => ({ space, items: items.filter((item) => item.space === space) })).filter((g) => g.items.length)
const DOT = { H: 'bg-emerald-500', P: 'bg-sky-500', D: 'bg-amber-500', I: 'bg-teal-500' } // viết đủ tên lớp để Tailwind sinh ra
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
      class="glass fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:bottom-auto md:flex md:h-screen md:shrink-0 md:flex-col md:overflow-y-auto md:border-r md:border-t-0 md:bg-rail md:px-3.5 md:pb-3 md:backdrop-blur-none"
      :class="closed ? 'md:w-14' : 'md:w-60'"
    >
      <div class="hidden h-16 shrink-0 items-center gap-2.5 px-1.5 md:flex" :class="{ 'justify-center !px-0': closed }">
        <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-zinc-900 text-[11px] font-bold text-white dark:bg-white dark:text-zinc-950" aria-hidden="true">DX</span>
        <span v-if="!closed" class="text-[15px] font-semibold tracking-[0.01em]">DX-OS</span>
      </div>

      <nav class="flex md:flex-col" :aria-label="t('nav.main')">
        <!-- Cây H-P-D-I luôn mở: tiêu đề trụ có chấm màu, các trang con nối nhau bằng một đường kẻ dọc. Điện thoại: `contents` để các mục vẫn nằm trong một hàng. -->
        <div v-for="group in groups" :key="group.space" class="contents md:block" :class="closed ? 'md:mt-3 md:border-t md:border-line md:pt-2 md:first:mt-0 md:first:border-0 md:first:pt-0' : 'md:mt-3 md:first:mt-0'">
          <div v-if="!closed" class="hidden items-center gap-[9px] px-2 pb-1.5 pt-1.5 text-xs font-semibold text-ink md:flex">
            <span class="size-2 rounded-[2px]" :class="DOT[group.space]" aria-hidden="true" />{{ group.space }} · {{ t(`space.${group.space}`) }}
          </div>
          <div class="contents md:flex md:flex-col" :class="closed ? '' : 'md:ml-[11px] md:border-l md:border-zinc-200/90 md:pl-3 dark:md:border-white/[0.08]'">
            <RouterLink
              v-for="item in group.items" :key="item.to"
              :to="item.to"
              class="group relative flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-[0.6875rem] font-medium text-pencil transition-colors md:h-[34px] md:flex-none md:flex-row md:gap-2.5 md:rounded-[7px] md:px-2.5 md:py-0 md:text-[13.5px] md:font-normal md:text-zinc-600 md:hover:bg-hover dark:md:text-zinc-400"
              :class="[phoneClass(item.to), closed ? 'md:justify-center' : '', { '!text-pen md:bg-emerald-500/[0.10] md:font-medium md:!text-zinc-950 md:dark:bg-white/[0.09] md:dark:!text-white': active(item.to, $route.path) }]"
            >
              <span v-if="active(item.to, $route.path) && !closed" class="absolute -left-[13px] top-[5px] bottom-[5px] hidden w-[3px] rounded-[3px] bg-emerald-600 md:block dark:bg-emerald-400" aria-hidden="true" />
              <component :is="item.icon" :size="16" :stroke-width="1.6" class="shrink-0 max-md:h-5 max-md:w-5" aria-hidden="true" />
              <span class="max-w-full truncate md:max-w-none md:flex-1" :class="{ 'md:sr-only': closed }">{{ t(item.label) }}</span>
            </RouterLink>
          </div>
        </div>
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

      <button type="button" class="mt-auto hidden p-2 text-pencil hover:text-ink md:inline-grid" :class="closed ? 'self-center' : 'self-end'" :aria-label="t('nav.main')" :aria-expanded="!closed" @click="fold">
        <PanelLeft :size="16" :stroke-width="1.6" aria-hidden="true" />
      </button>
    </aside>

    <div class="min-w-0 flex-1 pb-24 md:pb-0">
      <header class="sticky top-0 z-20 flex h-[52px] items-center justify-between gap-3 border-b border-line bg-ground px-4 md:px-8">
        <div class="flex min-w-0 flex-1 items-center gap-5">
          <div class="flex min-w-0 items-center gap-2 font-semibold md:hidden">
            <span class="grid h-6 w-6 place-items-center rounded-md bg-ink font-serif text-[0.625rem] font-bold text-on-ink" aria-hidden="true">DX</span>
            DX-OS
          </div>
          <nav v-if="current" class="hidden min-w-0 items-center gap-2 whitespace-nowrap text-[13px] text-pencil md:flex" aria-label="breadcrumb">
            <span>DX-OS</span><span aria-hidden="true">/</span>
            <span>{{ t(`space.${current.space}`) }}</span><span aria-hidden="true">/</span>
            <template v-if="crumb.text && route.path !== current.to"><span>{{ t(current.label) }}</span><span aria-hidden="true">/</span></template>
            <span class="truncate font-medium text-ink" aria-current="page">{{ crumb.text && route.path !== current.to ? crumb.text : t(current.label) }}</span>
          </nav>
          <QuickSearch :items="items" />
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          <button type="button" class="inline-flex h-[30px] items-center gap-1.5 rounded-lg border-zinc-200 px-3 text-[13px] text-zinc-600 hover:bg-hover md:border dark:border-white/10 dark:text-zinc-400" :aria-label="t('nav.language')" @click="setLang(i18n.lang === 'vi' ? 'en' : 'vi')">
            <Languages :size="16" :stroke-width="1.75" class="md:hidden" aria-hidden="true" />
            <span class="max-md:sr-only">{{ t('nav.langName') }}</span>
          </button>
          <div ref="account" class="relative">
            <button type="button" class="px-2 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400" :aria-label="auth.name" :aria-expanded="menu" @click="menu = !menu">{{ initials(auth.name) }}</button>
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
      <main id="main" class="p-6 md:px-8 md:pb-10 md:pt-7">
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
