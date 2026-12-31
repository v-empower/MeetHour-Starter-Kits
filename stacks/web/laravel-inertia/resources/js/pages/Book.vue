<script setup>
// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). The times
// and sessions come from the kit API; after booking, the guest goes to the waiting room with their private link.
import { onMounted, reactive, ref } from 'vue';
import { router, usePage } from '@inertiajs/vue3';
import { api, fill, formatTime, nextWeekdays, rememberBooking, ymd } from '../lib/kit.js';

const props = defineProps({
  flow: { type: String, required: true },
  copy: { type: Object, required: true }, // copy.book
  heading: { type: String, default: '' },
});
const kit = usePage().props.kit;
const f = (s, extra = {}) => fill(s, { ...kit.vars, ...extra });
const picker = ['one_to_one', 'group', 'webinar'].includes(props.flow);
const days = nextWeekdays(7);
const day = ref(ymd(days[0]));
const slots = ref(null); // null while loading
const sessions = ref(null);
const pick = ref('');
const form = reactive({ name: '', email: '', notes: '' });
const error = ref('');
const busy = ref(false);
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: kit.timezone });
let seq = 0;

async function loadSlots() {
  const mine = ++seq;
  slots.value = null;
  try {
    const r = await api(`/api/kit/slots?date=${day.value}`);
    if (mine === seq) slots.value = r.slots;
  } catch (e) {
    if (mine === seq) error.value = e.message;
  }
}

function chooseDay(d) {
  day.value = ymd(d);
  pick.value = '';
  loadSlots();
}

async function loadSessions() {
  try {
    const r = await api('/api/kit/sessions');
    pick.value = (r.sessions.find((s) => s.seatsLeft > 0) || {}).id || '';
    sessions.value = r.sessions;
  } catch (e) {
    error.value = e.message;
  }
}

onMounted(() => {
  if (props.flow === 'one_to_one') loadSlots();
  else if (props.flow === 'group' || props.flow === 'webinar') loadSessions();
});

async function submit() {
  if (busy.value) return;
  error.value = '';
  const body = { name: form.name, email: form.email, notes: form.notes };
  if (props.flow === 'one_to_one') body.startsAt = pick.value;
  if (props.flow === 'group' || props.flow === 'webinar') body.sessionId = pick.value;
  if (props.flow !== 'queue' && !pick.value) {
    error.value = props.flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.';
    return;
  }
  busy.value = true;
  try {
    const r = await api('/api/kit/bookings', { method: 'POST', body: JSON.stringify(body) });
    rememberBooking(r.booking.id, r.guestToken);
    router.visit(`/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
  } catch (e) {
    error.value = e.message;
    busy.value = false;
  }
}
</script>

<template>
  <div class="page"><div class="wrap">
    <div class="page-head"><div><h1>{{ heading }}</h1><p class="muted" style="margin: 8px 0 0">{{ f(copy.intro || '') }}</p></div></div>
    <form id="book-form" :class="picker ? 'layout-2' : ''" novalidate @submit.prevent="submit">
      <section v-if="flow === 'one_to_one'" class="card" aria-labelledby="slots-title">
        <h2 id="slots-title" style="font-size: 20px">{{ f(copy.slots || '') }}</h2>
        <div class="days" role="group" aria-label="Day" data-days>
          <button v-for="d in days" :key="ymd(d)" type="button" class="day" :aria-pressed="String(day === ymd(d))" :data-day="ymd(d)" @click="chooseDay(d)">
            <small>{{ d.toLocaleDateString(undefined, { weekday: 'short' }) }}</small>{{ d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }}
          </button>
        </div>
        <div data-slots>
          <p v-if="slots === null" class="muted">Loading…</p>
          <p v-else-if="slots.length === 0" class="muted">{{ f(copy.noSlots) }}</p>
          <div v-else class="slots" role="group" aria-label="Time">
            <button v-for="s in slots" :key="s.startsAt" type="button" class="slot" :disabled="!s.available" :aria-pressed="String(pick === s.startsAt)" :data-at="s.startsAt" @click="pick = s.startsAt">
              {{ time.format(new Date(s.startsAt)) }}
            </button>
          </div>
        </div>
        <p class="muted" style="margin-top: 12px; font-size: 14px">Times in {{ kit.timezone }}.</p>
      </section>
      <section v-else-if="flow === 'group' || flow === 'webinar'" class="card" aria-labelledby="sessions-title">
        <h2 id="sessions-title" style="font-size: 20px">{{ f(kit.vars.nounPlural) }}</h2>
        <div data-sessions>
          <p v-if="sessions === null" class="muted">Loading…</p>
          <p v-else-if="sessions.length === 0" class="muted">Nothing scheduled yet.</p>
          <div v-else class="list" role="group">
            <button
              v-for="s in sessions" :key="s.id" type="button" class="row session-pick"
              :style="{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' }"
              :aria-pressed="String(pick === s.id)" :disabled="!s.seatsLeft" :data-session="s.id" @click="pick = s.id"
            >
              <span class="who"><strong>{{ s.title }}</strong><span class="muted">{{ formatTime(s.startsAt, kit.timezone) }} · {{ s.durationMin }} min</span></span>
              <span class="badge">{{ s.seatsLeft ? f(copy.seats || '{count} seats left', { count: s.seatsLeft }) : f(copy.full || 'Full') }}</span>
            </button>
          </div>
        </div>
      </section>
      <section class="card" aria-label="Your details" data-details :style="picker ? null : { maxWidth: '560px' }">
        <div v-if="error" class="alert error" role="alert">{{ error }}</div>
        <div class="field"><label for="name">{{ f(copy.name || 'Your name') }}</label><input v-model="form.name" class="input" id="name" name="name" autocomplete="name" required maxlength="60"></div>
        <div class="field"><label for="email">{{ f(copy.email || 'E-mail') }}</label><input v-model="form.email" class="input" id="email" name="email" type="email" autocomplete="email" :required="flow !== 'queue'"></div>
        <div v-if="copy.notes" class="field"><label for="notes">{{ f(copy.notes) }}</label><textarea v-model="form.notes" class="input" id="notes" name="notes" maxlength="500"></textarea></div>
        <button class="btn" type="submit" style="width: 100%" :disabled="busy">{{ busy ? 'Please wait…' : f(copy.submit || 'Book') }}</button>
      </section>
    </form>
  </div></div>
</template>
