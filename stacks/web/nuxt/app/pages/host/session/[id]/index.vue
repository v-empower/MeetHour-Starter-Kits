<script setup lang="ts">
// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone).
// public/js/visit.js asks the kit API for the host's join token (the host code cookie) and embeds the meeting.
definePageMeta({ validate: (route) => /^[A-Za-z0-9_-]+$/.test(String(route.params.id)) });
const kit = await useKit();
const id = String(useRoute().params.id);
useKitPage({ title: 'Host', data: hostSessionData(kit, id, 'host'), scripts: ['js/visit.js'] });
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="visit"><p class="muted">Starting…</p></div>
  </div></div>
</template>
