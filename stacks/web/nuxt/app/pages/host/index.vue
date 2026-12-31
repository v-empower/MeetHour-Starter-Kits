<script setup lang="ts">
// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host, add sessions,
// Meeting settings, orders, webhooks, contacts and recordings. public/js/host.js runs it.
const kit = await useKit();
const products = await useProducts(kit);
useKitPage({ title: 'Host dashboard', data: hostData(kit, products), scripts: ['js/host.js'] });
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="host"><p class="muted">Loading…</p></div>
  </div></div>
</template>
