<script setup lang="ts">
// The guest's meeting: asks the kit API for a join token with the booking token and embeds the Meet Hour meeting.
// Live shopping and fundraising show the shop under the meeting.
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Meeting from '../components/Meeting.vue';
import JoinProblem from '../components/JoinProblem.vue';
import Shop from '../components/Shop.vue';
import { api, bookingToken, useKit, type ApiError, type Join } from '../kit';
import { fillWith } from '../../shared/fill';

const kit = useKit();
const route = useRoute();
const router = useRouter();
const id = String(route.params.id);
const copy = kit.useCase.copy.visit;
const token = bookingToken(id, route.query.t);
const join = ref<Join | null>(null);
const problem = ref<{ code?: string; message: string } | null>(null);
const ended = ref(false);
const f = (s: string | undefined) => fillWith(s, kit.vars);
const u = kit.useCase;
const shop = kit.payments?.mode === 'products' ? { provider: kit.payments.provider, icon: u.key === 'fundraising' ? 'heart' : 'shopping-bag' } : null;

onMounted(() => {
  api<{ join: Join }>(`/api/kit/bookings/${id}/join`, { method: 'POST', headers: { 'X-Booking-Token': token } })
    .then((r) => { join.value = r.join; })
    .catch((e: ApiError) => {
      // Not let in yet, or not paid yet: back to the waiting room (it has the payment step).
      if (e.code === 'not_admitted' || e.code === 'payment_required') router.replace(`/visit/${id}/waiting?t=${encodeURIComponent(token)}`);
      else problem.value = { code: e.code, message: e.message };
    });
});

const endsAt = (j: Join) => new Date(j.expiresAt ?? '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
</script>

<template>
  <div class="page"><div class="wrap">
    <div v-if="ended" class="card" style="max-width: 560px"><h1 style="font-size: 28px">{{ f(copy.ended) }}</h1><a class="btn" href="/">Back to home</a></div>
    <JoinProblem v-else-if="problem" :code="problem.code" :message="problem.message" />
    <p v-else-if="!join" class="muted">Getting your {{ String(kit.vars.noun) }} ready…</p>
    <template v-else>
      <div class="meeting-bar">
        <h1 style="font-size: 24px; margin: 0">{{ f(copy.title) }}</h1>
        <span><span v-if="join.demo" class="badge wait">Demo meeting · ends {{ endsAt(join) }}</span>{{ ' ' }}<button class="btn ghost small" type="button" @click="ended = true">{{ f(copy.leave) }}</button></span>
      </div>
      <Meeting :join="join" @leave="ended = true" @problem="(message) => (problem = { code: 'script', message })" />
      <div v-if="shop" style="margin-top: 24px"><Shop :copy="u.copy.shop" :pay="u.copy.pay" :provider="shop.provider" :icon="shop.icon" compact :prefill="{ name: join.displayName }" /></div>
    </template>
  </div></div>
</template>
