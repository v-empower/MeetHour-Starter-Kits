<script setup lang="ts">
// Why the meeting could not open, and what to do about it.
const props = defineProps<{ code?: string; message: string }>();
const demo = props.code === 'demo_unavailable';
</script>

<template>
  <div class="card" role="alert" style="max-width: 680px">
    <h1 style="font-size: 26px">{{ demo ? 'Demo meetings are not available right now' : code === 'too_early' ? 'It is a little early' : 'The meeting could not open' }}</h1>
    <p class="muted">{{ message }}</p>
    <p v-if="demo" class="muted">Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in <code>.env</code> (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.</p>
    <a class="btn ghost" href="/">Back to home</a>
  </div>
</template>
