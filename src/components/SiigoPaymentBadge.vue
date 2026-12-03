<script setup lang="ts">
import type { SiigoPaymentStatus } from '@/utils/siigoInvoices'

const props = defineProps<{ status: SiigoPaymentStatus }>()
const icons: Record<SiigoPaymentStatus, string> = {
  Pendiente: 'fa-clock',
  Vencida: 'fa-triangle-exclamation',
  Pagada: 'fa-circle-check',
  Anulada: 'fa-ban',
  'Por confirmar': 'fa-circle-question',
}
</script>

<template>
  <span class="siigo-payment-badge" :data-status="props.status">
    <i class="fas" :class="icons[props.status]" aria-hidden="true"></i>{{ props.status }}
  </span>
</template>

<style scoped>
.siigo-payment-badge { display: inline-flex; align-items: center; gap: 0.35rem; white-space: nowrap; border: 1px solid transparent; border-radius: 999px; padding: 0.22rem 0.58rem; background: var(--shell-input); color: var(--shell-muted); font-size: 0.7rem; font-weight: 750; }
.siigo-payment-badge[data-status='Pagada'] { border-color: #79c79655; background: #dbf2e4; color: #086534; }
.siigo-payment-badge[data-status='Vencida'] { border-color: #f0b35066; background: #fff0d9; color: #8a4b00; }
.siigo-payment-badge[data-status='Anulada'] { border-color: #ea888866; background: #fce4e4; color: #9a1b1b; }
[data-theme='dark'] .siigo-payment-badge[data-status='Pagada'] { background: #123522; color: #9ce2b4; }
[data-theme='dark'] .siigo-payment-badge[data-status='Vencida'] { background: #422c11; color: #ffd18a; }
[data-theme='dark'] .siigo-payment-badge[data-status='Anulada'] { background: #431c20; color: #ffafb4; }
</style>
