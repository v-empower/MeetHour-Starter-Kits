<script setup lang="ts">
// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). Paid bookings show the payment step first. public/js/waiting.js keeps
// it up to date.
definePageMeta({ validate: (route) => /^[A-Za-z0-9_-]+$/.test(String(route.params.id)) });
const kit = await useKit();
const id = String(useRoute().params.id);
useKitPage({ title: 'Waiting room', data: waitingData(kit, id), scripts: ['js/waiting.js'] });
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="waiting"><p class="muted">Loading…</p></div>
  </div></div>
</template>
