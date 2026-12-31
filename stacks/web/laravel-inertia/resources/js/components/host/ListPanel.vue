<script setup>
// Contacts and recordings: from Meet Hour in live mode (sample contacts and no recordings in demo mode).
import { inject, onMounted, ref } from 'vue';
import { api } from '../../lib/kit.js';

const props = defineProps({ which: { type: String, required: true } }); // contacts | recordings
const { p, setError } = inject('host');
const items = ref(null);

onMounted(async () => {
  try {
    const r = await api(`/api/kit/host/${props.which}`);
    items.value = r[props.which] || [];
  } catch (e) {
    setError(e.message);
  }
});

const emptyText = () => (props.which === 'recordings'
  ? (p.live ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).')
  : 'No contacts yet.');
</script>

<template>
  <section class="card">
    <h2 style="font-size: 20px">{{ which === 'contacts' ? 'Contacts' : 'Recordings' }}</h2>
    <p v-if="items === null" class="muted">Loading…</p>
    <p v-else-if="items.length === 0" class="muted">{{ emptyText() }}</p>
    <div v-else class="list">
      <div v-for="(item, i) in items" :key="item.id ?? i" class="row">
        <span class="who"><strong>{{ item.name }}</strong><span class="muted">{{ item.email != null ? item.email : (item.date != null ? item.date : '') }}</span></span>
        <span v-if="item.duration" class="muted">{{ item.duration }}</span>
      </div>
    </div>
  </section>
</template>
