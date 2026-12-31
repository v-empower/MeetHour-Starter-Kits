<!--
  Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host, add sessions,
  Meeting settings, orders, webhooks, contacts and recordings. static/js/host.js runs it.
-->
<script lang="ts">
  import Scripts from '$lib/components/Scripts.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{data.title} · {data.appName}</title></svelte:head>

<div class="page"><div class="wrap">
  <div id="host"><p class="muted">Loading…</p></div>
</div></div>

<Scripts page={data.page} scripts={data.scripts} />
