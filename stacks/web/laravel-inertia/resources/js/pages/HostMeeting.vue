<script setup>
// The host's side of a session (/host/session/{id}): joins as moderator (admits from the lobby, ends the meeting for
// everyone). At /host/session/{id}/observe (quality review) the supervisor watches silently with the read-only ghost
// toolbar; in demo mode the observer is visible to others and the page says so. Both need the host code (cookie).
import { onMounted, ref } from 'vue';
import { router } from '@inertiajs/vue3';
import JoinProblem from '../components/JoinProblem.vue';
import MeetHourMeeting from '../components/MeetHourMeeting.vue';
import { api } from '../lib/kit.js';

const props = defineProps({
  id: { type: String, required: true },
  role: { type: String, default: 'host' }, // host | observer
  hostLabel: { type: String, default: 'Host' },
  observer: { type: Object, default: null }, // copy.observer
  icons: { type: Object, default: () => ({}) },
});
const view = ref({ is: 'loading' }); // loading | meeting { join } | problem { code, message }
const o = props.observer || {};

const back = () => router.visit('/host');
const problem = (code, message) => { view.value = { is: 'problem', code: code || '', message: message || '' }; };

onMounted(async () => {
  try {
    const r = await api(`/api/kit/host/sessions/${props.id}/${props.role === 'observer' ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify({ name: props.hostLabel }) });
    view.value = { is: 'meeting', join: r.join };
  } catch (e) {
    if (e.status === 401) router.visit('/host', { replace: true });
    else problem(e.code, e.message);
  }
});
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="visit">
      <p v-if="view.is === 'loading'" class="muted">Starting…</p>
      <JoinProblem v-else-if="view.is === 'problem'" :code="view.code" :message="view.message" />
      <template v-else>
        <div class="meeting-bar">
          <div v-if="role === 'observer'" class="observer-head">
            <span class="pay-tile" aria-hidden="true" v-html="icons.observer"></span>
            <div><h1 style="font-size: 24px; margin: 0">{{ o.title }}</h1><p class="muted" style="margin: 0">{{ o.hint }}</p></div>
          </div>
          <h1 v-else style="font-size: 24px; margin: 0">{{ hostLabel }} view</h1>
          <span><span v-if="view.join.demo" class="badge wait">Demo meeting</span> <button class="btn ghost small" type="button" @click="back">Back to dashboard</button></span>
        </div>
        <div v-if="role === 'observer' && view.join.observerVisible" class="alert" role="status">{{ o.visible }}</div>
        <MeetHourMeeting :join="view.join" @leave="back" @problem="(e) => problem('script', e.message)" />
      </template>
    </div>
  </div></div>
</template>
