<script setup lang="ts">
// Page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video meetings
// by Meet Hour" line for white-label kits). In the browser public/js/kit.js runs the light / dark switch.
const kit = await useKit();
const t = kit.theme;
const u = kit.useCase;
const f = kitFill(kit);
const bookLink = u.pages.includes('book') || u.flow === 'queue';
const bookLabel = f(u.flow === 'queue' ? u.copy.cta : u.copy.book.title);
const year = new Date().getFullYear();

useHead({
  titleTemplate: (title) => (title ? `${title} · ${kit.appName}` : kit.appName),
  meta: [{ name: 'description', content: t.texts.text2 || t.summary }],
  // Light by default, dark with the system setting, and the switch's choice (data-scheme) over both.
  style: [{ innerHTML: themeCss(t) }],
  script: [{ innerHTML: "try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}" }],
  link: [{ rel: 'stylesheet', href: '/css/kit.css' }],
});
</script>

<template>
  <div>
    <a class="skip" href="#main">Skip to content</a>
    <header class="header">
      <div class="wrap">
        <a href="/" class="brand" :aria-label="`${kit.appName}, home`">
          <span class="brand-mark"><img v-if="t.logo" :src="t.logo" alt=""><KitIcon v-else :name="t.icon || 'video'" :size="20" /></span>
          <span class="brand-name">{{ kit.appName }}</span>
        </a>
        <nav class="nav" aria-label="Main">
          <a href="/#how" class="hide-sm">How it works</a>
          <a v-if="bookLink" href="/book">{{ bookLabel }}</a>
          <a href="/host">{{ u.hostLabel }}</a>
          <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
        </nav>
      </div>
    </header>
    <main id="main"><slot /></main>
    <footer class="footer">
      <div class="wrap">
        <span>© {{ year }} {{ kit.appName }}{{ kit.mode === 'demo' ? ' · Demo mode' : '' }}</span>
        <!-- White-label kits name no video provider on their own pages. -->
        <span v-if="!u.whiteLabel">Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
        <span v-else>Photo: Unsplash</span>
      </div>
    </footer>
  </div>
</template>
