<script setup lang="ts">
// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). Paid bookings are paid here first. Checks again every 4 seconds.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Payment from '../components/Payment.vue';
import { api, bookingToken, useKit } from '../kit';
import { fillWith, formatTime } from '../../shared/fill';

interface Data {
  booking: { id: string; name: string; status: string; paymentStatus?: string; amount?: number; currency?: string };
  session: { title: string; startsAt: string; durationMin: number; status: string };
}

const kit = useKit();
const route = useRoute();
const router = useRouter();
const id = String(route.params.id);
const u = kit.useCase;
const admit = u.admit;
const copy: Record<string, any> = { ...u.copy.waiting, done: u.copy.book.done, doneText: u.copy.book.doneText };
const payCopy = u.copy.pay;
const payments = kit.payments;
// Demo mode: nothing is scheduled ahead; the room is made at the first join (copy.demo.booked).
const demoNote = kit.mode === 'demo' ? u.copy.demo.booked ?? null : null;
const timezone = kit.timezone;
const token = bookingToken(id, route.query.t);
const headers = { 'X-Booking-Token': token };
const data = ref<Data | null>(null);
const error = ref('');
let leaving = false;
let timer: ReturnType<typeof setInterval> | undefined;

const f = (s: string | undefined) => fillWith(s, { ...kit.vars, time: data.value ? formatTime(data.value.session.startsAt, timezone) : '', title: data.value?.session.title ?? '' });

function go() {
  leaving = true;
  router.push(`/visit/${id}?t=${encodeURIComponent(token)}`);
}

async function refresh() {
  if (leaving) return;
  try {
    const d = await api<Data>(`/api/kit/bookings/${id}`, { headers });
    data.value = d;
    if (admit && d.booking.paymentStatus !== 'unpaid' && ['admitted', 'joined'].includes(d.booking.status)) go();
  } catch (e) {
    error.value = (e as Error).message;
  }
}

async function checkin() {
  await api(`/api/kit/bookings/${id}/checkin`, { method: 'POST', headers }).catch((e) => { error.value = e.message; });
  refresh();
}

onMounted(() => {
  refresh();
  timer = setInterval(refresh, 4000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div class="page"><div class="wrap">
    <div v-if="error && !data" class="alert error" role="alert">{{ error }}</div>
    <p v-else-if="!data" class="muted">Loading…</p>
    <div v-else class="layout-2">
      <section class="card" aria-live="polite">
        <template v-if="data.booking.paymentStatus === 'unpaid' && payments">
          <h1 style="font-size: 30px">{{ f(copy.done) }}</h1>
          <Payment :booking-id="id" :token="token" :amount="data.booking.amount ?? payments.price ?? 0" :currency="data.booking.currency ?? payments.currency"
            :provider="payments.provider" :copy="payCopy" @paid="refresh" />
        </template>
        <template v-else-if="admit">
          <h1 style="font-size: 30px">{{ f(copy.title) }}</h1>
          <div v-if="data.booking.status === 'waiting'" class="pulse" aria-hidden="true" />
          <p class="muted">{{ data.booking.status === 'waiting' ? f(copy.text) : f(copy.doneText) }}</p>
          <button v-if="data.booking.status !== 'waiting'" class="btn" @click="checkin">{{ f(copy.checkin) }}</button>
          <span v-else class="badge wait">{{ f(copy.title) }}</span>
        </template>
        <template v-else>
          <h1 style="font-size: 30px">{{ f(copy.done) }}</h1>
          <p class="muted">{{ f(copy.doneText) }}</p>
          <button class="btn" @click="go">{{ f(copy.checkin) }}</button>
        </template>
        <p v-if="demoNote" class="pay-test" style="margin-top: 16px">{{ demoNote }}</p>
        <div v-if="error" class="alert error" role="alert" style="margin-top: 14px">{{ error }}</div>
      </section>
      <aside class="card">
        <h2 style="font-size: 20px">{{ data.session.title }}</h2>
        <div class="kv">
          <span class="muted">When</span><span>{{ formatTime(data.session.startsAt, timezone) }}</span>
          <span class="muted">Length</span><span>{{ data.session.durationMin }} min</span>
          <span class="muted">Name</span><span>{{ data.booking.name }}</span>
          <template v-if="data.booking.paymentStatus && data.booking.paymentStatus !== 'none'">
            <span class="muted">{{ f(payCopy.title) }}</span>
            <span><span :class="data.booking.paymentStatus === 'unpaid' ? 'badge wait' : 'badge live'">{{ data.booking.paymentStatus === 'unpaid' ? f(payCopy.unpaid) : f(payCopy.paid) }}</span></span>
          </template>
        </div>
        <ul v-if="copy.tips?.length" class="tips" style="margin-top: 16px"><li v-for="t in copy.tips" :key="t">{{ t }}</li></ul>
        <p class="muted" style="font-size: 14px">Keep this link to come back: it is your private {{ String(kit.vars.noun) }} link.</p>
      </aside>
    </div>
  </div></div>
</template>
