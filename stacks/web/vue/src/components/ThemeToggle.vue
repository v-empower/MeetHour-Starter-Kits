<script setup lang="ts">
// Light / dark switch. The choice is kept on this device; with none, the system setting decides.
import { computed, onMounted, ref } from 'vue';

const props = defineProps<{ labels: { light: string; dark: string } }>();
const scheme = ref<'light' | 'dark' | null>(null);
const label = computed(() => (scheme.value === 'dark' ? props.labels.light : props.labels.dark));

onMounted(() => {
  let saved: string | null = null;
  try { saved = localStorage.getItem('kit-scheme'); } catch { /* private mode */ }
  scheme.value = saved === 'light' || saved === 'dark' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
});

function toggle() {
  const next = scheme.value === 'dark' ? 'light' : 'dark';
  scheme.value = next;
  try { localStorage.setItem('kit-scheme', next); } catch { /* private mode */ }
  document.documentElement.dataset.scheme = next;
}
</script>

<template>
  <button type="button" class="icon-btn" :aria-label="label" :title="label" @click="toggle">
    <span aria-hidden="true">{{ scheme === 'dark' ? '☀' : '☾' }}</span>
  </button>
</template>
