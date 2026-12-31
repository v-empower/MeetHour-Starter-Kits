<!--
  The host's side of a session (moderator), or at /host/session/{id}/observe the silent observer's (read-only ghost
  toolbar): static/js/visit.js joins and embeds the meeting.
-->
<script lang="ts">
  import Scripts from '$lib/components/Scripts.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{data.title} · {data.appName}</title></svelte:head>

<div class="page"><div class="wrap">
  <div id="visit"><p class="muted">Starting…</p></div>
</div></div>

<Scripts page={data.page} scripts={data.scripts} />
