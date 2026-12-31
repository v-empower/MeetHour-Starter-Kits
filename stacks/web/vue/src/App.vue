<script setup lang="ts">
import Shell from './components/Shell.vue';
</script>

<template>
  <Shell><RouterView :key="$route.path" /></Shell>
</template>
