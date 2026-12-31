<!-- Tests: a page inside the page frame (src/routes/+layout.svelte), as SvelteKit renders it. -->
<script lang="ts">
  import type { Component } from 'svelte';
  import Layout from '../src/routes/+layout.svelte';

  let { Page, data }: { Page: Component<{ data: any }>; data: any } = $props();
</script>

<Layout {data}><Page {data} /></Layout>
