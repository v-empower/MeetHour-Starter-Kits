<script setup>
// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), Meeting settings, and webhooks, contacts and recordings from Meet Hour. Use case
// features: paid / unpaid bookings, the Orders tab (use cases that sell), Observe silently (quality review) and the
// plan badge (use cases that need the Meet Hour Webinar plan in live mode). ?tab=settings|orders|webhooks|contacts|
// recordings opens a tab directly. The overview is read again every 5 seconds.
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue';
import { router, usePage } from '@inertiajs/vue3';
import ListPanel from '../components/host/ListPanel.vue';
import LoginForm from '../components/host/LoginForm.vue';
import OrdersPanel from '../components/host/OrdersPanel.vue';
import SettingsPanel from '../components/host/SettingsPanel.vue';
import TodayPanel from '../components/host/TodayPanel.vue';
import WebhooksPanel from '../components/host/WebhooksPanel.vue';
import { api, fill } from '../lib/kit.js';

const props = defineProps({
  heading: { type: String, default: '' },
  tab: { type: String, default: null },
  flow: { type: String, required: true },
  admit: { type: Boolean, default: false },
  copy: { type: Object, required: true }, // copy.host
  hint: { type: String, default: null },
  hostLabel: { type: String, default: 'Host' },
  guestLabel: { type: String, default: 'Guest' },
  session: { type: Object, default: () => ({ durationMin: 30, capacity: 1 }) },
  live: { type: Boolean, default: false },
  colors: { type: Object, default: () => ({}) },
  plan: { type: String, default: 'developer' },
  planBadge: { type: String, default: null },
  paidBookings: { type: Boolean, default: false },
  pay: { type: Object, default: null },
  payProvider: { type: String, default: null },
  shop: { type: Object, default: null },
  observer: { type: Object, default: null },
  scheduledLabel: { type: String, default: 'Scheduled on Meet Hour' },
});
const kit = usePage().props.kit;
const f = (s, extra = {}) => fill(s, { ...kit.vars, ...extra });

const tabs = computed(() => ({
  today: f(props.copy.upcoming), settings: 'Meeting settings', ...(props.shop ? { orders: f(props.shop.orders || 'Orders') } : {}),
  webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings',
}));
const current = ref(props.tab && Object.hasOwn(tabs.value, props.tab) ? props.tab : 'today');
const signedIn = ref(null); // null while checking
const data = ref(null);
const error = ref('');
const note = ref('');
let timer = null;

const stop = () => { clearInterval(timer); timer = null; };

async function load() {
  try {
    data.value = await api('/api/kit/host/overview');
    signedIn.value = true;
    if (!timer) timer = setInterval(load, 5000);
  } catch (e) {
    if (e.status === 401) { signedIn.value = false; stop(); } else error.value = e.message;
  }
}

/** Run a host action, then read the overview again; errors show above the tabs. */
async function act(fn) {
  error.value = '';
  try {
    await fn();
    await load();
  } catch (e) {
    error.value = e.message;
  }
}

function signedInNow() {
  error.value = '';
  note.value = '';
  load();
}

async function signOut() {
  await act(() => api('/api/kit/host/logout', { method: 'POST' }));
  signedIn.value = false;
  stop();
}

/** Open a tab and keep it in the address (?tab=), so a reload stays on it. */
function selectTab(t) {
  current.value = t;
  const url = new URL(window.location.href);
  if (t === 'today') url.searchParams.delete('tab'); else url.searchParams.set('tab', t);
  router.replace({ url: url.pathname + url.search, props: (p) => ({ ...p, tab: t === 'today' ? null : t }), preserveState: true, preserveScroll: true });
}

// What the panels share: the page's props and texts, the host actions and the messages above the tabs.
provide('host', { p: props, f, kit, act, setNote: (text) => { note.value = text; }, setError: (text) => { error.value = text; } });

onMounted(load);
onBeforeUnmount(stop);
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="host">
      <p v-if="signedIn === null && !error" class="muted">Loading…</p>
      <div v-else-if="signedIn === null" class="alert error" role="alert">{{ error }}</div>
      <LoginForm v-else-if="signedIn === false" @signed-in="signedInNow" />
      <template v-else>
        <div class="page-head">
          <div>
            <h1>{{ heading }}</h1>
            <p class="muted" style="margin: 6px 0 0">{{ data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.' }}</p>
            <p v-if="planBadge" style="margin: 8px 0 0"><span class="badge plan" :data-plan="plan">{{ planBadge }}</span></p>
          </div>
          <button class="btn ghost small" type="button" @click="signOut">Sign out</button>
        </div>
        <div data-alerts>
          <div v-if="error" class="alert error" role="alert">{{ error }}</div>
          <div v-if="note" class="alert" role="status">{{ note }}</div>
        </div>
        <div class="tabs" role="tablist">
          <button v-for="(name, t) in tabs" :key="t" type="button" role="tab" :aria-selected="String(current === t)" :data-tab="t" @click="selectTab(t)">{{ name }}</button>
        </div>
        <div data-panel>
          <TodayPanel v-if="current === 'today'" :data="data" />
          <SettingsPanel v-else-if="current === 'settings'" />
          <OrdersPanel v-else-if="current === 'orders'" :orders="data.orders || []" />
          <WebhooksPanel v-else-if="current === 'webhooks'" :events="data.events || []" />
          <ListPanel v-else :key="current" :which="current" />
        </div>
      </template>
    </div>
  </div></div>
</template>
