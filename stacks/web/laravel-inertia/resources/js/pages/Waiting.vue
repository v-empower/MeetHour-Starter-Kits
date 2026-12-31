<script setup>
// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). Paid bookings show the payment step first. Checks again every 4
// seconds (which also picks up a Stripe payment when the guest comes back from Stripe Checkout).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { router, usePage } from '@inertiajs/vue3';
import PayStep from '../components/PayStep.vue';
import { api, bookingToken, fill, formatTime, money, param } from '../lib/kit.js';

const props = defineProps({
  id: { type: String, required: true },
  admit: { type: Boolean, default: false },
  flow: { type: String, default: '' },
  copy: { type: Object, required: true },
  demoNote: { type: String, default: null },
  pay: { type: Object, default: null },
  payments: { type: Object, default: null },
  icons: { type: Object, default: () => ({}) },
});
const kit = usePage().props.kit;
const token = bookingToken(props.id, param('t'));
const headers = { 'X-Booking-Token': token };
const data = ref(null);
const error = ref('');
let leaving = false;
let timer = null;

const f = (s) => fill(s, { ...kit.vars, time: data.value ? formatTime(data.value.session.startsAt, kit.timezone) : '', title: data.value ? data.value.session.title : '' });
const waiting = computed(() => data.value?.booking.status === 'waiting');
const unpaid = computed(() => data.value?.booking.paymentStatus === 'unpaid' && Boolean(props.pay));

function go() {
  leaving = true;
  router.visit(`/visit/${props.id}?t=${encodeURIComponent(token)}`);
}

async function refresh() {
  if (leaving) return;
  try {
    data.value = await api(`/api/kit/bookings/${props.id}`, { headers });
    if (props.admit && ['admitted', 'joined'].includes(data.value.booking.status) && data.value.booking.paymentStatus !== 'unpaid') go();
  } catch (e) {
    error.value = e.message;
  }
}

async function checkin() {
  await api(`/api/kit/bookings/${props.id}/checkin`, { method: 'POST', headers }).catch((e) => { error.value = e.message; });
  refresh();
}

function paid(booking) {
  data.value = { ...data.value, booking };
}

onMounted(() => {
  refresh();
  timer = setInterval(refresh, 4000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="waiting">
      <div v-if="error && !data" class="alert error" role="alert">{{ error }}</div>
      <p v-else-if="!data" class="muted">Loading…</p>
      <div v-else class="layout-2">
        <section class="card" aria-live="polite">
          <template v-if="admit">
            <h1 style="font-size: 30px">{{ f(copy.title) }}</h1>
            <div v-if="waiting && !unpaid" class="pulse" aria-hidden="true"></div>
            <p class="muted">{{ waiting ? f(copy.text) : f(copy.doneText) }}</p>
            <PayStep v-if="unpaid" :id="id" :token="token" :booking="data.booking" :copy="pay" :payments="payments" :icon="icons.pay" :return-path="`/visit/${id}/waiting?checkout=1`" @paid="paid" />
            <button v-if="!waiting" :class="unpaid ? 'btn ghost' : 'btn'" type="button" @click="checkin">{{ f(copy.checkin) }}</button>
            <span v-else class="badge wait">{{ f(copy.title) }}</span>
          </template>
          <template v-else>
            <h1 style="font-size: 30px">{{ f(copy.done) }}</h1>
            <p class="muted">{{ f(copy.doneText) }}</p>
            <PayStep v-if="unpaid" :id="id" :token="token" :booking="data.booking" :copy="pay" :payments="payments" :icon="icons.pay" :return-path="`/visit/${id}/waiting?checkout=1`" @paid="paid" />
            <button v-else class="btn" type="button" @click="go">{{ f(copy.checkin) }}</button>
          </template>
          <p v-if="demoNote" class="pay-note" style="margin-top: 16px">{{ demoNote }}</p>
          <div v-if="error" class="alert error" role="alert" style="margin-top: 14px">{{ error }}</div>
        </section>
        <aside class="card">
          <h2 style="font-size: 20px">{{ data.session.title }}</h2>
          <div class="kv">
            <span class="muted">When</span><span>{{ formatTime(data.session.startsAt, kit.timezone) }}</span>
            <span class="muted">Length</span><span>{{ data.session.durationMin }} min</span>
            <span class="muted">Name</span><span>{{ data.booking.name }}</span>
            <template v-if="pay && data.booking.paymentStatus === 'paid'">
              <span class="muted">{{ pay.title }}</span><span><span class="badge live">{{ pay.paid }} · {{ money(data.booking.amount, data.booking.currency) }}</span></span>
            </template>
          </div>
          <ul v-if="copy.tips && copy.tips.length" class="tips" style="margin-top: 16px"><li v-for="tip in copy.tips" :key="tip">{{ tip }}</li></ul>
          <p class="muted" style="font-size: 14px">Keep this link to come back: it is your private {{ kit.vars.noun }} link.</p>
        </aside>
      </div>
    </div>
  </div></div>
</template>
