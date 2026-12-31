<script setup>
// The page frame: header with the brand and links, the light / dark switch, and the footer with credits (white-label
// kits name no video provider). The theme's colours are CSS variables from resources/views/app.blade.php.
import { computed } from 'vue';
import { Head, Link, usePage } from '@inertiajs/vue3';
import ThemeToggle from '../components/ThemeToggle.vue';

const page = usePage();
const kit = computed(() => page.props.kit);
</script>

<template>
  <Head :title="page.props.title || ''" />
  <a class="skip" href="#main">Skip to content</a>
  <header class="header">
    <div class="wrap">
      <Link href="/" class="brand" :aria-label="`${kit.appName}, home`">
        <span v-if="kit.logo" class="brand-mark"><img :src="kit.logo" alt=""></span>
        <span v-else class="brand-mark" v-html="kit.icon"></span>
        <span class="brand-name">{{ kit.appName }}</span>
      </Link>
      <nav class="nav" aria-label="Main">
        <a href="/#how" class="hide-sm">How it works</a>
        <Link v-if="kit.bookLink" href="/book">{{ kit.bookLabel }}</Link>
        <Link href="/host">{{ kit.hostLabel }}</Link>
        <ThemeToggle />
      </nav>
    </div>
  </header>
  <main id="main"><slot /></main>
  <footer class="footer">
    <div class="wrap">
      <span>© {{ kit.year }} {{ kit.appName }}{{ kit.mode === 'demo' ? ' · Demo mode' : '' }}</span>
      <span v-if="kit.whiteLabel">Photo: Unsplash</span>
      <span v-else>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
    </div>
  </footer>
</template>
