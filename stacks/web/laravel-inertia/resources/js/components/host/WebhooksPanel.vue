<script setup>
// Webhook events from Meet Hour (the latest 20), and a signed test event sent to the kit's own receiver.
import { inject } from 'vue';
import { api, formatTime } from '../../lib/kit.js';

defineProps({ events: { type: Array, default: () => [] } });
const { kit, act, setNote } = inject('host');

const sendTest = () => act(async () => {
  await api('/api/kit/host/webhook-test', { method: 'POST' });
  setNote('Test webhook received and its signature checked.');
});
</script>

<template>
  <section class="card">
    <div class="cta-row">
      <h2 style="font-size: 20px; margin: 0">Webhook events</h2>
      <button class="btn small" type="button" @click="sendTest">Send a test webhook</button>
    </div>
    <p class="muted" style="margin-top: 10px">Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event's signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
    <p v-if="events.length === 0" class="muted">No events yet.</p>
    <div v-else class="list">
      <div v-for="ev in events" :key="ev.id" class="row">
        <span class="who"><strong class="mono">{{ ev.type }}</strong><span class="muted">{{ ev.meetingId || '—' }}</span></span>
        <span class="muted">{{ formatTime(ev.receivedAt, kit.timezone) }}</span>
      </div>
    </div>
  </section>
</template>
