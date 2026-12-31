<script setup lang="ts">
// The guest's meeting: public/js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting (or shows
// the payment step while a paid booking is unpaid). Use cases that sell show the shop under the meeting.
definePageMeta({ validate: (route) => /^[A-Za-z0-9_-]+$/.test(String(route.params.id)) });
const kit = await useKit();
const products = await useProducts(kit);
const id = String(useRoute().params.id);
const shop = shopData(kit, products);
useKitPage({ title: 'Video call', data: visitData(kit, id), shop, scripts: ['js/visit.js'] });
</script>

<template>
  <div class="page"><div class="wrap">
    <div id="visit"><p class="muted">Getting your {{ kit.useCase.session.noun }} ready…</p></div>
    <ShopPanel v-if="shop" :shop="shop" compact />
  </div></div>
</template>
