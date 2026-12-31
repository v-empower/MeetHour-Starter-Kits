<script setup>
// Light / dark switch: the choice is kept on this device (and applied before the page paints, see app.blade.php);
// with none, the system setting decides.
import { computed, onMounted, ref } from 'vue';

const scheme = ref('light');
const label = computed(() => (scheme.value === 'dark' ? 'Use light mode' : 'Use dark mode'));

onMounted(() => {
  let kept = null;
  try { kept = localStorage.getItem('kit-scheme'); } catch (e) { /* private mode */ }
  scheme.value = kept === 'light' || kept === 'dark' ? kept : (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
});

function toggle() {
  scheme.value = scheme.value === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('kit-scheme', scheme.value); } catch (e) { /* private mode */ }
  document.documentElement.dataset.scheme = scheme.value;
}
</script>

<template>
  <button type="button" class="icon-btn" data-theme-toggle :aria-label="label" :title="label" @click="toggle">
    <span aria-hidden="true">{{ scheme === 'dark' ? '☀' : '☾' }}</span>
  </button>
</template>
