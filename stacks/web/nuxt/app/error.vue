<script setup lang="ts">
// Unknown page (and any page that failed), in the kit's frame.
import type { NuxtError } from '#app';

const props = defineProps<{ error: NuxtError }>();
const notFound = props.error.statusCode === 404;
useKitPage({ title: notFound ? 'Not found' : 'Error' });
</script>

<template>
  <NuxtLayout>
    <div class="page"><div class="wrap">
      <div class="card" style="max-width: 560px">
        <h1 style="font-size: 28px">{{ notFound ? 'This page could not be found' : 'Something went wrong' }}</h1>
        <p class="muted">{{ notFound ? 'The link may be old or mistyped.' : 'Please try again in a moment.' }}</p>
        <a class="btn" href="/">Back to home</a>
      </div>
    </div></div>
  </NuxtLayout>
</template>
