<script setup>
// Unknown page (bootstrap/app.php renders it for any 404 outside the kit API).
import { Link } from '@inertiajs/vue3';
</script>

<template>
  <div class="page"><div class="wrap">
    <div class="card" style="max-width: 560px">
      <h1 style="font-size: 28px">This page could not be found</h1>
      <p class="muted">The link may be old or mistyped.</p>
      <Link class="btn" href="/">Back to home</Link>
    </div>
  </div></div>
</template>
