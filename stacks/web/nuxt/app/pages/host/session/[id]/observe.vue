<script setup lang="ts">
// Observe silently (use cases with observer: true, quality review): the supervisor watches the session with the
// read-only ghost toolbar, hidden from the others in live mode. public/js/visit.js asks for the observer's join token.
definePageMeta({ validate: (route) => /^[A-Za-z0-9_-]+$/.test(String(route.params.id)) });
const kit = await useKit();
if (!kit.useCase.observer) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true });
const id = String(useRoute().params.id);
useKitPage({ title: kit.useCase.copy.observer?.title ?? 'Observing', data: hostSessionData(kit, id, 'observer'), scripts: ['js/visit.js'] });
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="visit"><p class="muted">Starting…</p></div>
  </div></div>
</template>
