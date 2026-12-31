<!--
  The page's browser scripts, at the end of the page: its data as JSON (#kit-data), static/js/kit.js (kit API calls, the
  light / dark switch, the payment step, the embedded meeting) and the page's own scripts from static/js/. Plain
  JavaScript shared with the other server-rendered kits: SvelteKit sends no client-side app (csr = false).
-->
<script lang="ts">
  import { version } from '$app/environment';
  import { dataScript, scriptTags } from '$lib/html';

  let { page = null, scripts = [] }: { page?: unknown; scripts?: string[] } = $props();
</script>

{#if page}{@html dataScript('kit-data', page)}{/if}
{@html scriptTags(['js/kit.js', ...scripts], version)}
