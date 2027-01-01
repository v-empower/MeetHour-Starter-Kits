<script setup lang="ts">
// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), Meeting settings, webhooks, contacts and recordings from Meet Hour, orders (shops,
// fundraising) and the silent observer (quality review). ?tab=settings|webhooks|contacts|recordings|orders opens a tab.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import MeetingSettings from '../components/MeetingSettings.vue';
import { api, useKit, type ApiError } from '../kit';
import { fillWith, formatMoney, formatTime, type Vars } from '../../shared/fill';

interface Booking { id: string; name: string; email: string; status: string; notes: string; paymentStatus?: string }
interface Session { id: string; title: string; startsAt: string; durationMin: number; seatsLeft: number; capacity: number; status: string; hasMeeting?: boolean }
interface Order { id: string; productName: string; quantity: number; amount: number; currency: string; buyerName: string; buyerEmail: string; status: string; createdAt: string }
interface Overview {
  waiting: { booking: Booking; session: Session }[]; upcoming: { session: Session; bookings: Booking[] }[];
  events: { id: string; type: string; meetingId: string; receivedAt: string }[]; orders?: Order[]; mode: string;
}
type Tab = 'today' | 'orders' | 'settings' | 'webhooks' | 'contacts' | 'recordings';
type Item = { id?: string; name: string; email?: string; date?: string; duration?: string };

const kit = useKit();
const route = useRoute();
const router = useRouter();
const u = kit.useCase;
const copy = u.copy.host;
const title = fillWith(copy.title, kit.vars);
const f = (s: string | undefined, extra: Vars = {}) => fillWith(s, { ...kit.vars, ...extra });
const sells = kit.payments?.mode === 'products';
const TAB_NAMES: Record<Tab, string> = { today: '', orders: 'Orders', settings: 'Meeting settings', webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };
const TABS: Tab[] = ['today', ...(sells ? ['orders' as Tab] : []), 'settings', 'webhooks', 'contacts', 'recordings'];
const planBadge = u.plan === 'webinar' ? u.copy.plan.webinar ?? null : null;
const tabName = (t: Tab) => (t === 'today' ? f(copy.upcoming) : t === 'orders' ? f(u.copy.shop.orders ?? TAB_NAMES.orders) : TAB_NAMES[t]);
const initial = route.query.tab as Tab | undefined;

const signedIn = ref<boolean | null>(null);
const data = ref<Overview | null>(null);
const tab = ref<Tab>(initial && TABS.includes(initial) ? initial : 'today');
const list = ref<Item[] | null>(null);
const error = ref('');
const note = ref('');
const canAdd = u.flow === 'group' || u.flow === 'webinar';
let timer: ReturnType<typeof setInterval> | undefined;

async function load() {
  try {
    data.value = await api<Overview>('/api/kit/host/overview');
    signedIn.value = true;
  } catch (e) {
    if ((e as ApiError).status === 401) signedIn.value = false; else error.value = (e as Error).message;
  }
}

onMounted(load);
watch(signedIn, (yes) => {
  clearInterval(timer);
  if (yes) timer = setInterval(load, 5000);
});
onBeforeUnmount(() => clearInterval(timer));

watch([tab, signedIn], ([t, yes]) => {
  list.value = null;
  if (yes && (t === 'contacts' || t === 'recordings')) {
    api<Record<string, Item[]>>(`/api/kit/host/${t}`).then((r) => { list.value = r[t] ?? []; }).catch((e) => { error.value = e.message; });
  }
}, { immediate: true });

function selectTab(t: Tab) {
  tab.value = t;
  router.replace({ query: t === 'today' ? {} : { tab: t } });
}

async function login(e: Event) {
  error.value = '';
  try {
    await api('/api/kit/host/login', { method: 'POST', body: JSON.stringify({ code: new FormData(e.currentTarget as HTMLFormElement).get('code') }) });
    note.value = '';
    load();
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function act(fn: () => Promise<unknown>) {
  error.value = '';
  try {
    await fn();
    await load();
  } catch (e) {
    error.value = (e as Error).message;
  }
}

async function addSession(e: Event) {
  const formEl = e.currentTarget as HTMLFormElement;
  const form = new FormData(formEl);
  const local = String(form.get('startsAt') ?? '');
  await act(() => api('/api/kit/host/sessions', { method: 'POST', body: JSON.stringify({
    title: form.get('title'), startsAt: local ? new Date(local).toISOString() : '', durationMin: Number(form.get('durationMin')), capacity: Number(form.get('capacity')),
  }) }));
  formEl.reset();
}

const signOut = () => act(async () => { await api('/api/kit/host/logout', { method: 'POST' }); signedIn.value = false; });
const admitGuest = (id: string) => act(() => api(`/api/kit/host/bookings/${id}/admit`, { method: 'POST' }));
const testWebhook = () => act(async () => { await api('/api/kit/host/webhook-test', { method: 'POST' }); note.value = 'Test webhook received and its signature checked.'; });
const start = (id: string) => router.push(`/host/session/${id}`);
const observe = (id: string) => router.push(`/host/session/${id}?observe=1`);
</script>

<template>
  <div class="page"><div class="wrap">
    <p v-if="signedIn === null" class="muted">Loading…</p>
    <form v-else-if="!signedIn" class="card" style="max-width: 440px" @submit.prevent="login">
      <h1 style="font-size: 28px">{{ title }}</h1>
      <p class="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).<template v-if="kit.hint"> In demo mode it is <code>{{ kit.hint }}</code>.</template></p>
      <div v-if="error" class="alert error" role="alert">{{ error }}</div>
      <div class="field"><label for="code">Host code</label><input id="code" class="input" name="code" type="password" autocomplete="current-password" :value="kit.hint ?? ''" required></div>
      <button class="btn" type="submit">Sign in</button>
    </form>
    <p v-else-if="!data" class="muted">Loading…</p>
    <template v-else>
      <div class="page-head">
        <div>
          <h1>{{ title }}</h1><span v-if="planBadge" class="badge plan">{{ planBadge }}</span>
          <p class="muted" style="margin: 6px 0 0">{{ data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.' }}</p>
        </div>
        <button class="btn ghost small" type="button" @click="signOut">Sign out</button>
      </div>
      <div v-if="error" class="alert error" role="alert">{{ error }}</div>
      <div v-if="note" class="alert" role="status">{{ note }}</div>
      <div class="tabs" role="tablist">
        <button v-for="t in TABS" :key="t" type="button" role="tab" :aria-selected="tab === t" @click="selectTab(t)">{{ tabName(t) }}</button>
      </div>

      <div v-if="tab === 'today'" class="layout-2">
        <div class="list">
          <section v-if="u.admit || data.waiting.length" class="card" aria-labelledby="waiting-title">
            <h2 id="waiting-title" style="font-size: 20px">{{ f(copy.waiting) }} <span class="badge wait">{{ data.waiting.length }}</span></h2>
            <p v-if="data.waiting.length === 0" class="muted">Nobody is waiting.</p>
            <div v-else class="list">
              <div v-for="{ booking, session } in data.waiting" :key="booking.id" class="row">
                <span class="who"><strong>{{ booking.name }}</strong><span class="muted">{{ session.title }} · {{ formatTime(session.startsAt, kit.timezone) }}</span></span>
                <span style="display: flex; gap: 8px; flex-wrap: wrap">
                  <button class="btn small" type="button" @click="admitGuest(booking.id)">{{ f(copy.admit) }}</button>
                  <button class="btn ghost small" type="button" @click="start(session.id)">{{ f(copy.join) }}</button>
                </span>
              </div>
            </div>
          </section>
          <section class="card" aria-labelledby="upcoming-title">
            <h2 id="upcoming-title" style="font-size: 20px">{{ f(copy.upcoming) }}</h2>
            <p v-if="data.upcoming.length === 0" class="muted">{{ f(copy.empty) }}</p>
            <div v-else class="list">
              <div v-for="{ session, bookings } in data.upcoming" :key="session.id" class="row">
                <span class="who"><strong>{{ session.title }}</strong>
                  <span class="muted">{{ formatTime(session.startsAt, kit.timezone) }} · {{ session.durationMin }} min · {{ bookings.length ? bookings.map((b) => b.name + (b.paymentStatus === 'unpaid' ? ` (${f(u.copy.pay.unpaid ?? 'not paid')})` : '')).join(', ') : `No ${u.guestLabel.toLowerCase()}s yet` }}</span></span>
                <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
                  <span v-if="session.status === 'live'" class="badge live">Live</span>
                  <span v-if="data.mode === 'live' && session.hasMeeting" class="badge">{{ f(u.copy.demo.scheduled ?? 'Scheduled on Meet Hour') }}</span>
                  <button class="btn small" type="button" @click="start(session.id)">{{ f(copy.join) }}</button>
                  <button v-if="u.observer" class="btn ghost small" type="button" @click="observe(session.id)">{{ f(u.copy.observer.button ?? 'Observe silently') }}</button>
                </span>
              </div>
            </div>
          </section>
        </div>
        <form v-if="canAdd" class="card" aria-labelledby="add-title" @submit.prevent="addSession">
          <h2 id="add-title" style="font-size: 20px">New {{ String(kit.vars.noun) }}</h2>
          <div class="field"><label for="title">Title</label><input id="title" class="input" name="title" required maxlength="120"></div>
          <div class="field"><label for="startsAt">Starts</label><input id="startsAt" class="input" name="startsAt" type="datetime-local" required></div>
          <div class="field"><label for="durationMin">Length (minutes)</label><input id="durationMin" class="input" name="durationMin" type="number" min="5" max="480" :value="u.session.durationMin"></div>
          <div class="field"><label for="capacity">Seats</label><input id="capacity" class="input" name="capacity" type="number" min="1" :value="u.session.capacity"></div>
          <button class="btn" type="submit">Add {{ String(kit.vars.noun) }}</button>
        </form>
        <aside v-else class="card"><h2 style="font-size: 20px">Share your booking page</h2><p class="muted">{{ u.guestLabel }}s book on <a href="/book">/book</a>. You see them here as soon as they book{{ u.admit ? ' or check in' : '' }}.</p></aside>
      </div>

      <section v-if="tab === 'orders'" class="card">
        <h2 style="font-size: 20px">{{ f(u.copy.shop.orders ?? 'Orders') }}</h2>
        <p v-if="!data.orders?.length" class="muted">{{ f(u.copy.shop.empty ?? 'No orders yet.') }}</p>
        <div v-else class="list">
          <div v-for="o in data.orders" :key="o.id" class="row">
            <span class="who"><strong>{{ o.productName }}{{ o.quantity > 1 ? ` × ${o.quantity}` : '' }} · {{ formatMoney(o.amount, o.currency) }}</strong><span class="muted">{{ o.buyerName }} · {{ o.buyerEmail }} · {{ formatTime(o.createdAt, kit.timezone) }}</span></span>
            <span :class="o.status === 'paid' ? 'badge live' : 'badge wait'">{{ o.status === 'paid' ? f(u.copy.pay.paid ?? 'Paid') : f(u.copy.pay.unpaid ?? 'Not paid yet') }}</span>
          </div>
        </div>
      </section>

      <MeetingSettings v-if="tab === 'settings'" />

      <section v-if="tab === 'webhooks'" class="card">
        <div class="cta-row"><h2 style="font-size: 20px; margin: 0">Webhook events</h2>
          <button class="btn small" type="button" @click="testWebhook">Send a test webhook</button></div>
        <p class="muted" style="margin-top: 10px">Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event's signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
        <p v-if="data.events.length === 0" class="muted">No events yet.</p>
        <div v-else class="list">
          <div v-for="ev in data.events" :key="ev.id" class="row"><span class="who"><strong class="mono">{{ ev.type }}</strong><span class="muted">{{ ev.meetingId || '—' }}</span></span><span class="muted">{{ formatTime(ev.receivedAt, kit.timezone) }}</span></div>
        </div>
      </section>

      <section v-if="tab === 'contacts' || tab === 'recordings'" class="card">
        <h2 style="font-size: 20px">{{ tab === 'contacts' ? 'Contacts' : 'Recordings' }}</h2>
        <p v-if="list === null" class="muted">Loading…</p>
        <p v-else-if="list.length === 0" class="muted">{{ tab === 'recordings' ? (kit.mode === 'live' ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).') : 'No contacts yet.' }}</p>
        <div v-else class="list">
          <div v-for="(item, i) in list" :key="item.id ?? i" class="row"><span class="who"><strong>{{ item.name }}</strong><span class="muted">{{ item.email ?? item.date ?? '' }}</span></span><span v-if="item.duration" class="muted">{{ item.duration }}</span></div>
        </div>
      </section>

    </template>
  </div></div>
</template>
