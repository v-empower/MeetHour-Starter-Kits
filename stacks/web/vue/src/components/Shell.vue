<script setup lang="ts">
// Page frame: header with the brand and links, footer with credits (white-label kits leave out the Meet Hour line).
import { RouterLink } from 'vue-router';
import Icon from './Icon.vue';
import ThemeToggle from './ThemeToggle.vue';
import { useKit } from '../kit';
import { fillWith } from '../../shared/fill';

const kit = useKit();
const t = kit.theme;
const u = kit.useCase;
const name = kit.appName;
const fill = (s?: string) => fillWith(s, kit.vars);
const year = new Date().getFullYear();
</script>

<template>
  <a class="skip" href="#main">Skip to content</a>
  <header class="header">
    <div class="wrap">
      <RouterLink to="/" class="brand" :aria-label="`${name}, home`">
        <span class="brand-mark"><img v-if="t.logo" :src="t.logo" alt=""><Icon v-else :name="t.icon" :size="20" /></span>
        <span class="brand-name">{{ name }}</span>
      </RouterLink>
      <nav class="nav" aria-label="Main">
        <RouterLink to="/#how" class="hide-sm">How it works</RouterLink>
        <RouterLink v-if="u.pages.includes('book') || u.flow === 'queue'" to="/book">{{ fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title) }}</RouterLink>
        <RouterLink to="/host">{{ u.hostLabel }}</RouterLink>
        <ThemeToggle :labels="{ light: 'Use light mode', dark: 'Use dark mode' }" />
      </nav>
    </div>
  </header>
  <main id="main"><slot /></main>
  <footer class="footer">
    <div class="wrap">
      <span>© {{ year }} {{ name }}{{ kit.mode === 'demo' ? ' · Demo mode' : '' }}</span>
      <span v-if="u.whiteLabel">Photo: Unsplash</span>
      <span v-else>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
    </div>
  </footer>
</template>
