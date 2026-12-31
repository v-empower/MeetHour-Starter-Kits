<!--
  Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
  (use cases that sell or take gifts), the theme's two feature sections and "How it works".
-->
<script lang="ts">
  import Icon from '$lib/components/Icon.svelte';
  import Scripts from '$lib/components/Scripts.svelte';
  import Shop from '$lib/components/Shop.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const t = $derived(data.texts);
</script>

<svelte:head><title>{data.appName}</title></svelte:head>

<section class="hero" style="background-image: url({data.photo})">
  <div class="wrap">
    {#if data.demo}
      <span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>
    {/if}
    <div class="kicker">{t.title}</div>
    <h1>{t.text1}</h1>
    <p>{t.text2}</p>
    <div class="actions">
      <a class="btn" href={data.cta.href}>{data.cta.label} →</a>
      <a class="btn secondary" href="#how">How it works</a>
    </div>
  </div>
</section>

{#if data.shop}
  <Shop shop={data.shop} />
{/if}

<section class="section surface">
  <div class="wrap">
    <h2>{t.features_title}</h2>
    <p class="lead">{t.features_text}</p>
    <div class="grid3">
      {#each t.features as [title, text], i (i)}
        <article class="card">
          <span class="ico"><Icon name={data.featureIcons[i] ?? 'check'} /></span>
          <h3>{title}</h3>
          <p class="muted">{text}</p>
        </article>
      {/each}
    </div>
  </div>
</section>

<section class="section" id="how">
  <div class="wrap">
    <h2>How it works</h2>
    <p class="lead">{data.howItWorks}</p>
    <div class="grid3">
      {#each data.steps as [title, text], i (i)}
        <article class="card">
          <span class="step-no">{i + 1}</span>
          <h3>{title}</h3>
          <p class="muted">{text}</p>
        </article>
      {/each}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap">
    <h2>{t.video_title}</h2>
    <p class="lead">{t.video_text}</p>
    <div class="grid3">
      {#each t.videofeatures as [title, text], i (i)}
        <article class="card">
          <span class="ico"><Icon name={data.videoFeatureIcons[i] ?? 'video'} /></span>
          <h3>{title}</h3>
          <p>{text}</p>
        </article>
      {/each}
    </div>
    <div class="cta-row" style="margin-top: 32px">
      <p style="margin: 0">{data.summary}</p>
      <a class="btn" href={data.cta.href}>{data.cta.label}</a>
    </div>
  </div>
</section>

<Scripts scripts={data.shop ? ['js/shop.js'] : []} />
