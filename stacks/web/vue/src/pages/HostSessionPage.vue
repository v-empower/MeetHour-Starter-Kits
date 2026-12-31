<script setup lang="ts">
// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). With
// ?observe=1 (quality review) a supervisor watches silently instead: read-only buttons, hidden in live mode.
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Meeting from '../components/Meeting.vue';
import JoinProblem from '../components/JoinProblem.vue';
import { api, useKit, type ApiError, type Join } from '../kit';

const kit = useKit();
const route = useRoute();
const router = useRouter();
const id = String(route.params.id);
const hostLabel = kit.useCase.hostLabel;
const observing = route.query.observe === '1';
const copy = kit.useCase.copy.observer;
const join = ref<Join | null>(null);
const problem = ref<{ code?: string; message: string } | null>(null);

onMounted(() => {
  api<{ join: Join }>(`/api/kit/host/sessions/${id}/${observing ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify(observing ? {} : { name: hostLabel }) })
    .then((r) => { join.value = r.join; })
    .catch((e: ApiError) => {
      if (e.status === 401) router.replace('/host');
      else problem.value = { code: e.code, message: e.message };
    });
});
const back = () => router.push('/host');
</script>

<template>
  <div class="page"><div class="wrap">
    <JoinProblem v-if="problem" :code="problem.code" :message="problem.message" />
    <p v-else-if="!join" class="muted">Starting…</p>
    <template v-else>
      <div class="meeting-bar">
        <h1 style="font-size: 24px; margin: 0">{{ observing ? copy.title ?? 'Observing' : `${hostLabel} view` }}</h1>
        <span><span v-if="join.demo" class="badge wait">Demo meeting</span>{{ ' ' }}<button class="btn ghost small" type="button" @click="back">Back to dashboard</button></span>
      </div>
      <div v-if="observing" class="alert" role="status">{{ join.observerVisible ? copy.visible : copy.hint }}</div>
      <Meeting :join="join" @leave="back" @problem="(message) => (problem = { code: 'script', message })" />
    </template>
  </div></div>
</template>
