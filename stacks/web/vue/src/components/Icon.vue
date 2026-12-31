<script setup lang="ts">
// Feather icons, the set the Meet Hour dashboard themes name. The server sends the few this theme uses (page data).
import { computed } from 'vue';
import { useKit } from '../kit';

const props = withDefaults(defineProps<{ name: string; size?: number; label?: string }>(), { size: 22, label: '' });
const kit = useKit();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const svg = computed(() => {
  const name = kit.icons[props.name] !== undefined ? props.name : 'circle';
  const a11y = props.label ? `aria-hidden="false" focusable="false" role="img" aria-label="${esc(props.label)}"` : 'aria-hidden="true" focusable="false"';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${props.size}" height="${props.size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
    + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-${name}" ${a11y}>${kit.icons[name] ?? ''}</svg>`;
});
</script>

<template>
  <span style="display: inline-flex; line-height: 0" v-html="svg" />
</template>
