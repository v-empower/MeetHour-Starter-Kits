<!--
  Page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video meetings
  by Meet Hour" line for white-label kits).
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { version } from '$app/environment';
  import Icon from '$lib/components/Icon.svelte';
  import { schemeScript, styleTag } from '$lib/html';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<svelte:head>
  <meta name="description" content={data.description} />
  {@html styleTag(data.themeCss)}
  {@html schemeScript}
  <link rel="stylesheet" href="/css/kit.css?v={encodeURIComponent(version)}" />
</svelte:head>

<a class="skip" href="#main">Skip to content</a>
<header class="header">
  <div class="wrap">
    <a href="/" class="brand" aria-label="{data.appName}, home">
      <span class="brand-mark">{#if data.brand.logo}<img src={data.brand.logo} alt="" />{:else}<Icon name={data.brand.icon} size={20} />{/if}</span>
      <span class="brand-name">{data.appName}</span>
    </a>
    <nav class="nav" aria-label="Main">
      <a href="/#how" class="hide-sm">How it works</a>
      {#if data.bookLink}<a href="/book">{data.bookLabel}</a>{/if}
      <a href="/host">{data.hostLabel}</a>
      <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
    </nav>
  </div>
</header>
<main id="main">{@render children()}</main>
<footer class="footer">
  <div class="wrap">
    <span>© {data.year} {data.appName}{data.demo ? ' · Demo mode' : ''}</span>
    {#if data.meetHourCredit}
      <span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
    {:else}
      <span>Photo: Unsplash</span>
    {/if}
  </div>
</footer>
