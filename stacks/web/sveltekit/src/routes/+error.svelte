<!-- Unknown page (404) or a page that could not be shown. -->
<script lang="ts">
  import { page } from '$app/state';
  import Scripts from '$lib/components/Scripts.svelte';
</script>

<svelte:head><title>{page.status === 404 ? 'Not found' : 'Error'} · {page.data.appName ?? 'Meet Hour'}</title></svelte:head>

<div class="page"><div class="wrap">
  <div class="card" style="max-width: 560px">
    <h1 style="font-size: 28px">{page.status === 404 ? 'This page could not be found' : 'Something went wrong'}</h1>
    <p class="muted">{page.status === 404 ? 'The link may be old or mistyped.' : 'Please try again in a moment.'}</p>
    <a class="btn" href="/">Back to home</a>
  </div>
</div></div>

<Scripts />
