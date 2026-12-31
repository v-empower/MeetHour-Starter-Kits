<script setup>
// The payment step of an unpaid booking: what it costs, "Pay {amount}", the test-payment notice (no Stripe key:
// nothing is charged and the booking is paid at once), and errors. With Stripe the page moves to Stripe Checkout;
// Stripe sends the guest back to returnPath (?checkout=1), where the page asks for the booking again.
import { computed, ref } from 'vue';
import { api, fill, money, param } from '../lib/kit.js';

const props = defineProps({
  id: { type: String, required: true },
  token: { type: String, default: '' },
  booking: { type: Object, required: true },
  copy: { type: Object, required: true }, // copy.pay
  payments: { type: Object, default: null },
  icon: { type: String, default: '' },
  returnPath: { type: String, required: true },
});
const emit = defineEmits(['paid']);
const amount = computed(() => money(props.booking.amount, props.booking.currency));
const busy = ref(false);
const redirecting = ref(false);
const error = ref('');
const back = param('checkout');

async function pay() {
  busy.value = true;
  error.value = '';
  try {
    const r = await api(`/api/kit/bookings/${props.id}/pay`, {
      method: 'POST', headers: { 'X-Booking-Token': props.token }, body: JSON.stringify({ returnUrl: window.location.origin + props.returnPath }),
    });
    if (r.checkoutUrl) {
      redirecting.value = true;
      window.location.href = r.checkoutUrl;
      return;
    }
    emit('paid', r.booking);
  } catch (e) {
    busy.value = false;
    error.value = e.message;
  }
}
</script>

<template>
  <section class="pay-step" :aria-label="copy.title" data-pay-step>
    <div class="pay-head">
      <span class="pay-tile" aria-hidden="true" v-html="icon"></span>
      <div class="pay-what"><strong>{{ copy.title }}</strong><span class="muted">{{ [payments && payments.label, amount].filter(Boolean).join(' · ') }}</span></div>
      <span class="badge wait">{{ copy.unpaid }}</span>
    </div>
    <p class="muted" style="margin: 0">{{ copy.required }}</p>
    <div><button class="btn" type="button" data-pay :disabled="busy" @click="pay">{{ fill(copy.button, { amount }) }}</button></div>
    <p v-if="payments && payments.provider === 'test'" class="pay-note">{{ copy.test }}</p>
    <p v-if="back" class="muted" style="margin: 0; font-size: 14px">{{ copy.back }}</p>
    <div aria-live="polite">
      <p v-if="redirecting" class="muted" style="margin: 0">{{ copy.redirect }}</p>
      <div v-else-if="error" class="alert error" role="alert" style="margin: 0">{{ error }}</div>
    </div>
  </section>
</template>
