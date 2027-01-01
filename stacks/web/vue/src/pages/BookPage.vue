<script setup lang="ts">
// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, rememberBooking, useKit } from '../kit';
import { fillWith, formatTime, type Vars } from '../../shared/fill';

interface Slot { startsAt: string; available: boolean }
interface Session { id: string; title: string; startsAt: string; durationMin: number; seatsLeft: number; status: string }

const kit = useKit();
const router = useRouter();
const u = kit.useCase;
const flow = u.flow;
const copy = u.copy.book;
const timezone = kit.timezone;
const f = (s: string | undefined, extra: Vars = {}) => fillWith(s, { ...kit.vars, ...extra });

function nextDays(count: number) {
  const out: Date[] = [];
  const d = new Date();
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const days = nextDays(7);
const day = ref(ymd(days[0]));
const slots = ref<Slot[] | null>(null);
const sessions = ref<Session[] | null>(null);
const pick = ref('');
const error = ref('');
const busy = ref(false);
const hasPicker = flow === 'one_to_one' || flow === 'group' || flow === 'webinar';
const time = computed(() => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: timezone }));
let seq = 0;

watch(day, () => {
  if (flow === 'one_to_one') {
    const mine = ++seq;
    slots.value = null;
    api<{ slots: Slot[] }>(`/api/kit/slots?date=${day.value}`)
      .then((r) => { if (mine === seq) slots.value = r.slots; })
      .catch((e) => { if (mine === seq) error.value = e.message; });
  } else if (flow === 'group' || flow === 'webinar') {
    api<{ sessions: Session[] }>('/api/kit/sessions')
      .then((r) => { sessions.value = r.sessions; pick.value = r.sessions.find((s) => s.seatsLeft > 0)?.id ?? ''; })
      .catch((e) => { error.value = e.message; });
  }
}, { immediate: true });

function chooseDay(d: Date) {
  day.value = ymd(d);
  pick.value = '';
}

async function submit(e: Event) {
  error.value = '';
  const form = new FormData(e.currentTarget as HTMLFormElement);
  const body: Record<string, string> = { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? ''), notes: String(form.get('notes') ?? '') };
  if (flow === 'one_to_one') body.startsAt = pick.value;
  if (flow === 'group' || flow === 'webinar') body.sessionId = pick.value;
  if (flow !== 'queue' && !pick.value) {
    error.value = flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.';
    return;
  }
  busy.value = true;
  try {
    const r = await api<{ booking: { id: string }; guestToken: string }>('/api/kit/bookings', { method: 'POST', body: JSON.stringify(body) });
    rememberBooking(r.booking.id, r.guestToken);
    await router.push(`/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
  } catch (err) {
    error.value = (err as Error).message;
    busy.value = false;
  }
}
</script>

<template>
  <div class="page"><div class="wrap">
    <div class="page-head"><div><h1>{{ f(flow === 'queue' ? u.copy.cta : copy.title) }}</h1><p class="muted" style="margin: 8px 0 0">{{ f(copy.intro) }}</p></div></div>
    <form :class="hasPicker ? 'layout-2' : ''" novalidate @submit.prevent="submit">
      <section v-if="flow === 'one_to_one'" class="card" aria-labelledby="slots-title">
        <h2 id="slots-title" style="font-size: 20px">{{ f(copy.slots) }}</h2>
        <div class="days" role="group" aria-label="Day">
          <button v-for="d in days" :key="ymd(d)" type="button" class="day" :aria-pressed="day === ymd(d)" @click="chooseDay(d)">
            <small>{{ d.toLocaleDateString(undefined, { weekday: 'short' }) }}</small>{{ d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }}
          </button>
        </div>
        <p v-if="slots === null" class="muted">Loading…</p>
        <p v-else-if="slots.length === 0" class="muted">{{ f(copy.noSlots) }}</p>
        <div v-else class="slots" role="group" aria-label="Time">
          <button v-for="s in slots" :key="s.startsAt" type="button" class="slot" :disabled="!s.available" :aria-pressed="pick === s.startsAt" @click="pick = s.startsAt">
            {{ time.format(new Date(s.startsAt)) }}
          </button>
        </div>
        <p class="muted" style="margin-top: 12px; font-size: 14px">Times in {{ timezone }}.</p>
      </section>
      <section v-else-if="flow === 'group' || flow === 'webinar'" class="card" aria-labelledby="sessions-title">
        <h2 id="sessions-title" style="font-size: 20px">{{ f(String(kit.vars.nounPlural)) }}</h2>
        <p v-if="sessions === null" class="muted">Loading…</p>
        <p v-else-if="sessions.length === 0" class="muted">Nothing scheduled yet.</p>
        <div v-else class="list" role="group">
          <button v-for="s in sessions" :key="s.id" type="button" class="row session-pick" :style="{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' }"
            :aria-pressed="pick === s.id" :disabled="!s.seatsLeft" @click="pick = s.id">
            <span class="who"><strong>{{ s.title }}</strong><span class="muted">{{ formatTime(s.startsAt, timezone) }} · {{ s.durationMin }} min</span></span>
            <span class="badge">{{ s.seatsLeft ? f(copy.seats ?? '{count} seats left', { count: s.seatsLeft }) : f(copy.full ?? 'Full') }}</span>
          </button>
        </div>
      </section>
      <section class="card" aria-label="Your details" :style="hasPicker ? undefined : { maxWidth: '560px' }">
        <div v-if="error" class="alert error" role="alert">{{ error }}</div>
        <div class="field"><label for="name">{{ f(copy.name) }}</label><input id="name" class="input" name="name" autocomplete="name" required maxlength="60"></div>
        <div class="field"><label for="email">{{ f(copy.email) }}</label><input id="email" class="input" name="email" type="email" autocomplete="email" :required="flow !== 'queue'"></div>
        <div v-if="copy.notes" class="field"><label for="notes">{{ f(copy.notes) }}</label><textarea id="notes" class="input" name="notes" maxlength="500" /></div>
        <button class="btn" type="submit" :disabled="busy" style="width: 100%">{{ busy ? 'Please wait…' : f(copy.submit) }}</button>
      </section>
    </form>
  </div></div>
</template>
