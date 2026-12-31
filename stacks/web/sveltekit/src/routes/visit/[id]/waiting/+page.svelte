<!--
  Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
  admit) or when it is time to join (the rest). static/js/waiting.js keeps it up to date.
-->
<script lang="ts">
  import Scripts from '$lib/components/Scripts.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{data.title} · {data.appName}</title></svelte:head>

<div class="page"><div class="wrap">
  <div id="waiting"><p class="muted">Loading…</p></div>
</div></div>

<Scripts page={data.page} scripts={data.scripts} />
