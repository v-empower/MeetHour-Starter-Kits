<!-- A feather icon (the set the Meet Hour dashboard themes name), decorative unless it has a label. -->
<script lang="ts">
  import { icon } from '$lib/icon';

  let { name, size = 22, label = null }: { name: string; size?: number; label?: string | null } = $props();
</script>

{@html icon(name, size, label)}
