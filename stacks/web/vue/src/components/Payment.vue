<script setup lang="ts">
// The payment step of a paid booking (paid sessions, marketplace): test payments mark it paid at once; with Stripe the
// guest goes to Stripe Checkout and comes back to the waiting room, which shows it paid.
import { ref } from 'vue';
import { api } from '../kit';
import { fillWith, formatMoney } from '../../shared/fill';

const props = defineProps<{ bookingId: string; token: string; amount: number; currency: string; provider: 'stripe' | 'test'; copy: Record<string, string> }>();
const emit = defineEmits<{ paid: [] }>();
const busy = ref(false);
const error = ref('');
const money = formatMoney(props.amount, props.currency);

async function pay() {
  busy.value = true;
  error.value = '';
  try {
    const r = await api<{ checkoutUrl?: string }>(`/api/kit/bookings/${props.bookingId}/pay`, {
      method: 'POST', headers: { 'X-Booking-Token': props.token }, body: JSON.stringify({ returnUrl: window.location.href }),
    });
    if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
    else emit('paid');
  } catch (e) {
    error.value = (e as Error).message;
    busy.value = false;
  }
}
</script>

<template>
  <div class="pay" aria-live="polite">
    <div class="pay-amount"><span class="muted">{{ fillWith(copy.title, {}) }}</span><strong>{{ money }}</strong></div>
    <p class="muted" style="margin: 0 0 14px">{{ fillWith(copy.required, {}) }}</p>
    <button class="btn" :disabled="busy" @click="pay">{{ busy && provider === 'stripe' ? fillWith(copy.redirect, {}) : fillWith(copy.button, { amount: money }) }}</button>
    <p v-if="provider === 'test'" class="pay-test">{{ fillWith(copy.test, {}) }}</p>
    <div v-if="error" class="alert error" role="alert" style="margin-top: 12px">{{ error }}</div>
  </div>
</template>
