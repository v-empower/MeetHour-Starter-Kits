<script setup>
// A new class or webinar (group and webinar flows): title, start (the browser's local time), length and seats. In
// live mode the kit schedules its Meet Hour meeting at once.
import { inject, reactive } from 'vue';
import { api } from '../../lib/kit.js';

const { p, kit, act } = inject('host');
const blank = () => ({ title: '', startsAt: '', durationMin: p.session.durationMin, capacity: p.session.capacity });
const form = reactive(blank());

async function submit() {
  const local = form.startsAt;
  await act(() => api('/api/kit/host/sessions', { method: 'POST', body: JSON.stringify({
    title: form.title, startsAt: local ? new Date(local).toISOString() : '', durationMin: Number(form.durationMin), capacity: Number(form.capacity),
  }) }));
  Object.assign(form, blank());
}
</script>

<template>
  <form class="card" aria-labelledby="add-title" @submit.prevent="submit">
    <h2 id="add-title" style="font-size: 20px">New {{ kit.vars.noun }}</h2>
    <div class="field"><label for="title">Title</label><input v-model="form.title" class="input" id="title" name="title" required maxlength="120"></div>
    <div class="field"><label for="startsAt">Starts</label><input v-model="form.startsAt" class="input" id="startsAt" name="startsAt" type="datetime-local" required></div>
    <div class="field"><label for="durationMin">Length (minutes)</label><input v-model="form.durationMin" class="input" id="durationMin" name="durationMin" type="number" min="5" max="480"></div>
    <div class="field"><label for="capacity">Seats</label><input v-model="form.capacity" class="input" id="capacity" name="capacity" type="number" min="1"></div>
    <button class="btn" type="submit">Add {{ kit.vars.noun }}</button>
  </form>
</template>
