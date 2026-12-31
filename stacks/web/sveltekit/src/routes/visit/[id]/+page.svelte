<!--
  The guest's meeting: static/js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting (or shows
  the payment step while a paid booking is unpaid). Use cases that sell show the shop under the meeting.
-->
<script lang="ts">
  import Scripts from '$lib/components/Scripts.svelte';
  import Shop from '$lib/components/Shop.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{data.title} · {data.appName}</title></svelte:head>

<div class="page"><div class="wrap">
  <div id="visit"><p class="muted">Getting your {data.noun} ready…</p></div>
  {#if data.shop}
    <Shop shop={data.shop} compact />
  {/if}
</div></div>

<Scripts page={data.page} scripts={data.scripts} />
