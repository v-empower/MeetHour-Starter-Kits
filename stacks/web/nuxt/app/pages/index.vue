<script setup lang="ts">
// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell or take gifts), the theme's two feature sections and "How it works".
const kit = await useKit();
const products = await useProducts(kit);
const t = kit.theme;
const u = kit.useCase;
const f = kitFill(kit);
const cta = u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host';
const photo = /^https?:\/\//.test(t.photo ?? '') ? t.photo : `/${String(t.photo ?? '').replace(/^\/+/, '')}`;
const shop = shopData(kit, products);
useKitPage({ shop });
</script>

<template>
  <div>
    <section class="hero" :style="`background-image: url(${photo})`">
      <div class="wrap">
        <span v-if="kit.mode === 'demo'" class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>
        <div class="kicker">{{ t.texts.title }}</div>
        <h1>{{ t.texts.text1 }}</h1>
        <p>{{ t.texts.text2 }}</p>
        <div class="actions">
          <a class="btn" :href="cta">{{ f(u.copy.cta) }} →</a>
          <a class="btn secondary" href="#how">How it works</a>
        </div>
      </div>
    </section>

    <ShopPanel v-if="shop" :shop="shop" />

    <section class="section surface">
      <div class="wrap">
        <h2>{{ t.texts.features_title }}</h2>
        <p class="lead">{{ t.texts.features_text }}</p>
        <div class="grid3">
          <article v-for="([title, text], i) in t.texts.features" :key="title" class="card">
            <span class="ico"><KitIcon :name="t.featureIcons[i] ?? 'check'" /></span>
            <h3>{{ title }}</h3>
            <p class="muted">{{ text }}</p>
          </article>
        </div>
      </div>
    </section>

    <section id="how" class="section">
      <div class="wrap">
        <h2>How it works</h2>
        <p class="lead">{{ u.summary }}</p>
        <div class="grid3">
          <article v-for="([title, text], i) in u.copy.steps" :key="title" class="card">
            <span class="step-no">{{ i + 1 }}</span>
            <h3>{{ f(title) }}</h3>
            <p class="muted">{{ f(text) }}</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section band">
      <div class="wrap">
        <h2>{{ t.texts.video_title }}</h2>
        <p class="lead">{{ t.texts.video_text }}</p>
        <div class="grid3">
          <article v-for="([title, text], i) in t.texts.videofeatures" :key="title" class="card">
            <span class="ico"><KitIcon :name="t.videoFeatureIcons[i] ?? 'video'" /></span>
            <h3>{{ title }}</h3>
            <p>{{ text }}</p>
          </article>
        </div>
        <div class="cta-row" style="margin-top: 32px">
          <p style="margin: 0">{{ t.summary }}</p>
          <a class="btn" :href="cta">{{ f(u.copy.cta) }}</a>
        </div>
      </div>
    </section>
  </div>
</template>
