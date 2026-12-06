<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->
<script setup>
import { Banknote, Calendar, ShoppingBag, Stamp, File } from 'lucide-vue-next'

defineProps({ category: { type: String, default: '' } })
const ICONS = { 'Tài chính': Banknote, 'Nhân sự': Calendar, 'Mua sắm': ShoppingBag, 'Hành chính': Stamp } // i18n-ok: khóa dữ liệu nhóm hồ sơ
</script>

<template>
  <component :is="ICONS[category] ?? File" :size="20" class="shrink-0 text-pencil" aria-hidden="true" />
</template>
