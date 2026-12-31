<script setup>
// Why the meeting could not open, and what to do about it.
import { Link } from '@inertiajs/vue3';
import { joinProblemTitle } from '../lib/kit.js';

defineProps({ code: { type: String, default: '' }, message: { type: String, default: '' } });
</script>

<template>
  <div class="card" role="alert" style="max-width: 680px">
    <h1 style="font-size: 26px">{{ joinProblemTitle(code) }}</h1>
    <p class="muted">{{ message }}</p>
    <p v-if="code === 'plan_required'" class="muted">The account in <code>.env</code> needs that plan for this kind of meeting (Meet Hour dashboard › Plans). Demo mode works without it.</p>
    <p v-if="code === 'demo_unavailable'" class="muted">Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in <code>.env</code> (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.</p>
    <Link class="btn ghost" href="/">Back to home</Link>
  </div>
</template>
