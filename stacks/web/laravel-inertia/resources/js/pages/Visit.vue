<script setup>
// The guest's meeting: asks the kit API for a join token with the booking token and embeds the Meet Hour meeting. A
// paid booking that is not paid yet gets the payment step instead (402 payment_required), then joins; a booking the
// host has not admitted yet goes back to the waiting room. Use cases that sell show the shop under the meeting.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Link, router, usePage } from '@inertiajs/vue3';
import JoinProblem from '../components/JoinProblem.vue';
import MeetHourMeeting from '../components/MeetHourMeeting.vue';
import PayStep from '../components/PayStep.vue';
import ShopPanel from '../components/ShopPanel.vue';
import { api, bookingToken, fill, formatTime, param } from '../lib/kit.js';

const props = defineProps({
  id: { type: String, required: true },
  copy: { type: Object, required: true }, // copy.visit
  pay: { type: Object, default: null },
  payments: { type: Object, default: null },
  icons: { type: Object, default: () => ({}) },
  shop: { type: Object, default: null },
});
const kit = usePage().props.kit;
const f = (s) => fill(s, kit.vars);
const token = bookingToken(props.id, param('t'));
const headers = { 'X-Booking-Token': token };
const view = ref({ is: 'loading' }); // loading | meeting { join } | pay { booking, session } | ended | problem { code, message }
const ends = computed(() => (view.value.join?.demo ? new Date(view.value.join.expiresAt || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''));
let checks = 0;
let timer = null;

const problem = (code, message) => { view.value = { is: 'problem', code: code || '', message: message || '' }; };
const ended = () => { view.value = { is: 'ended' }; };

async function join() {
  try {
    const r = await api(`/api/kit/bookings/${props.id}/join`, { method: 'POST', headers });
    view.value = { is: 'meeting', join: r.join };
  } catch (e) {
    if (e.code === 'not_admitted') router.visit(`/visit/${props.id}/waiting?t=${encodeURIComponent(token)}`, { replace: true });
    else if (e.code === 'payment_required') payment();
    else problem(e.code, e.message);
  }
}

// Unpaid: the payment step. Back from Stripe Checkout (?checkout=1) the booking is asked for again every few seconds
// (the Stripe webhook, or the kit asking Stripe, marks it paid), then the meeting opens.
async function payment() {
  try {
    const { booking, session } = await api(`/api/kit/bookings/${props.id}`, { headers });
    if (booking.paymentStatus !== 'unpaid' || !props.pay) { join(); return; }
    view.value = { is: 'pay', booking, session };
    if (param('checkout') && checks++ < 20) timer = setTimeout(payment, 4000);
  } catch (e) {
    problem(e.code, e.message);
  }
}

onMounted(join);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="visit">
      <p v-if="view.is === 'loading'" class="muted">Getting your {{ kit.vars.noun }} ready…</p>
      <JoinProblem v-else-if="view.is === 'problem'" :code="view.code" :message="view.message" />
      <div v-else-if="view.is === 'ended'" class="card" style="max-width: 560px">
        <h1 style="font-size: 28px">{{ f(copy.ended) }}</h1>
        <Link class="btn" href="/">Back to home</Link>
      </div>
      <div v-else-if="view.is === 'pay'" class="card pay-card">
        <h1 style="font-size: 26px">{{ f(copy.title) }}</h1>
        <p class="muted">{{ view.session.title }} · {{ formatTime(view.session.startsAt, kit.timezone || 'UTC') }}</p>
        <PayStep :id="id" :token="token" :booking="view.booking" :copy="pay" :payments="payments" :icon="icons.pay" :return-path="`/visit/${id}?checkout=1`" @paid="join" />
      </div>
      <template v-else>
        <div class="meeting-bar">
          <h1 style="font-size: 24px; margin: 0">{{ f(copy.title) }}</h1>
          <span><span v-if="view.join.demo" class="badge wait">Demo meeting · ends {{ ends }}</span> <button class="btn ghost small" type="button" @click="ended">{{ f(copy.leave) }}</button></span>
        </div>
        <MeetHourMeeting :join="view.join" @leave="ended" @problem="(e) => problem('script', e.message)" />
      </template>
    </div>
    <ShopPanel v-if="shop" :shop="shop" compact />
  </div></div>
</template>
