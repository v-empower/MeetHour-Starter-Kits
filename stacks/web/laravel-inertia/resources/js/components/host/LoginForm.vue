<script setup>
// Sign in with the host code (HOST_ACCESS_CODE; "demo" in demo mode, filled in). The kit API sets an httpOnly cookie.
import { inject, ref } from 'vue';
import { api } from '../../lib/kit.js';

const emit = defineEmits(['signed-in']);
const { p } = inject('host');
const code = ref(p.hint || '');
const error = ref('');

async function submit() {
  error.value = '';
  try {
    await api('/api/kit/host/login', { method: 'POST', body: JSON.stringify({ code: code.value }) });
    emit('signed-in');
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<template>
  <form class="card" style="max-width: 440px" @submit.prevent="submit">
    <h1 style="font-size: 28px">{{ p.heading }}</h1>
    <p class="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).<template v-if="p.hint"> In demo mode it is <code>{{ p.hint }}</code>.</template></p>
    <div v-if="error" class="alert error" role="alert" data-login-error>{{ error }}</div>
    <div class="field"><label for="code">Host code</label><input v-model="code" class="input" id="code" name="code" type="password" autocomplete="current-password" required></div>
    <button class="btn" type="submit">Sign in</button>
  </form>
</template>
