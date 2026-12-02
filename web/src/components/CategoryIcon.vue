<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->
<script setup>
import { Banknote, CalendarDays, ShoppingCart, Stamp, FileText } from 'lucide-vue-next'

defineProps({ category: { type: String, default: '' } })
const ICONS = { 'Tài chính': Banknote, 'Nhân sự': CalendarDays, 'Mua sắm': ShoppingCart, 'Hành chính': Stamp } // i18n-ok: khóa dữ liệu nhóm hồ sơ
</script>

<template>
  <component :is="ICONS[category] ?? FileText" :size="20" class="shrink-0 text-pencil" aria-hidden="true" />
</template>
