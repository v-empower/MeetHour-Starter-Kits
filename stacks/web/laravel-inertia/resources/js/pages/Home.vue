<script setup>
// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell or take gifts), the theme's two feature sections and "How it works".
import { computed } from 'vue';
import { Link, usePage } from '@inertiajs/vue3';
import ShopPanel from '../components/ShopPanel.vue';
import { fill } from '../lib/kit.js';

const props = defineProps({
  theme: { type: Object, required: true },
  useCase: { type: Object, required: true },
  photo: { type: String, default: '' },
  cta: { type: String, default: '/book' },
  icons: { type: Object, default: () => ({ features: [], videoFeatures: [] }) },
  shop: { type: Object, default: null },
});
const page = usePage();
const kit = computed(() => page.props.kit);
const f = (s) => fill(s, kit.value.vars);
const t = computed(() => props.theme.texts);
</script>

<template>
  <section class="hero" :style="{ backgroundImage: `url(${photo})` }">
    <div class="wrap">
      <span v-if="kit.mode === 'demo'" class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>
      <div class="kicker">{{ t.title }}</div>
      <h1>{{ t.text1 }}</h1>
      <p>{{ t.text2 }}</p>
      <div class="actions">
        <Link class="btn" :href="cta">{{ f(useCase.copy.cta) }} →</Link>
        <a class="btn secondary" href="#how">How it works</a>
      </div>
    </div>
  </section>

  <ShopPanel v-if="shop" :shop="shop" />

  <section class="section surface">
    <div class="wrap">
      <h2>{{ t.features_title }}</h2>
      <p class="lead">{{ t.features_text }}</p>
      <div class="grid3">
        <article v-for="([title, text], i) in t.features" :key="title" class="card">
          <span class="ico" v-html="icons.features[i]"></span>
          <h3>{{ title }}</h3>
          <p class="muted">{{ text }}</p>
        </article>
      </div>
    </div>
  </section>

  <section class="section" id="how">
    <div class="wrap">
      <h2>How it works</h2>
      <p class="lead">{{ useCase.summary }}</p>
      <div class="grid3">
        <article v-for="([title, text], i) in useCase.copy.steps" :key="i" class="card">
          <span class="step-no">{{ i + 1 }}</span>
          <h3>{{ f(title) }}</h3>
          <p class="muted">{{ f(text) }}</p>
        </article>
      </div>
    </div>
  </section>

  <section class="section band">
    <div class="wrap">
      <h2>{{ t.video_title }}</h2>
      <p class="lead">{{ t.video_text }}</p>
      <div class="grid3">
        <article v-for="([title, text], i) in t.videofeatures" :key="title" class="card">
          <span class="ico" v-html="icons.videoFeatures[i]"></span>
          <h3>{{ title }}</h3>
          <p>{{ text }}</p>
        </article>
      </div>
      <div class="cta-row" style="margin-top: 32px">
        <p style="margin: 0">{{ theme.summary }}</p>
        <Link class="btn" :href="cta">{{ f(useCase.copy.cta) }}</Link>
      </div>
    </div>
  </section>
</template>
