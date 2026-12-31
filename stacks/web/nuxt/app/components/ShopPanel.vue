<script setup lang="ts">
// Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
// (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with their
// status. public/js/shop.js sends the orders (the page adds it with useKitPage({ shop })). Test payments say so; Stripe
// opens its payment page.
import type { ShopData } from '~/utils/pages';

const props = defineProps<{ shop: ShopData; compact?: boolean }>();
const f = (text: string | undefined) => fillWith(text, props.shop.vars);
const c = props.shop.copy;
const quantity = f(c.quantity ?? 'Quantity');
</script>

<template>
  <section :class="compact ? 'shop-panel card' : 'section shop-section'" id="shop" aria-labelledby="shop-title" data-shop>
    <div :class="compact ? '' : 'wrap'">
      <div class="shop-head">
        <h2 id="shop-title">{{ f(c.title ?? 'Shop') }}</h2>
        <p v-if="shop.provider === 'test'" class="pay-note"><KitIcon name="info" :size="16" /><span>{{ shop.pay.test ?? 'Test payment: no money is taken.' }}</span></p>
      </div>
      <div class="shop">
        <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
          <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
          <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
          <div data-shop-status aria-live="polite" />
        </form>
        <div class="products">
          <article v-for="p in shop.products" :key="p.id" class="card product" :data-product="p.id">
            <div class="product-top">
              <span class="product-tile"><img v-if="p.imageUrl" :src="p.imageUrl" alt=""><KitIcon v-else name="gift" /></span>
              <div class="product-body">
                <h3>{{ p.name }}</h3>
                <p v-if="p.description" class="muted">{{ p.description }}</p>
              </div>
            </div>
            <div class="product-buy">
              <strong class="price">{{ formatMoney(p.price, p.currency) }}</strong>
              <select :id="`qty-${p.id}`" class="input qty" data-qty :title="quantity" :aria-label="`${quantity}: ${p.name}`">
                <option v-for="q in 10" :key="q" :value="q">{{ q }}</option>
              </select>
              <button class="btn" type="button" :data-buy="p.id">{{ f(c.buy ?? 'Buy') }}</button>
            </div>
          </article>
        </div>
      </div>
    </div>
  </section>
</template>
