<script setup lang="ts">
// A feather icon (shared/utils/icon.ts), decorative unless it has a label.
const props = withDefaults(defineProps<{ name: string; size?: number; label?: string }>(), { size: 22, label: undefined });
const svg = featherSvg(props.name, props.size, props.label);
</script>

<template>
  <span style="display:inline-flex;line-height:0" v-html="svg" />
</template>
