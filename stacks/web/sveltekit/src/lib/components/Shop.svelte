<!--
  Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
  (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with their
  status. static/js/shop.js sends the orders (the page adds it to its scripts). Test payments say so; Stripe opens its
  payment page. compact: the panel under the meeting on the visit page.
-->
<script lang="ts">
  import { formatMoney } from '$lib/fill';
  import { dataScript } from '$lib/html';
  import Icon from './Icon.svelte';

  interface ShopProduct { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }
  interface ShopPanel {
    products: ShopProduct[]; title: string; buy: string; quantity: string; provider: 'stripe' | 'test'; testNote: string; data: unknown;
  }

  let { shop, compact = false }: { shop: ShopPanel; compact?: boolean } = $props();
</script>

<section class={compact ? 'shop-panel card' : 'section shop-section'} id="shop" aria-labelledby="shop-title" data-shop>
  <div class={compact ? '' : 'wrap'}>
    <div class="shop-head">
      <h2 id="shop-title">{shop.title}</h2>
      {#if shop.provider === 'test'}
        <p class="pay-note"><Icon name="info" size={16} /><span>{shop.testNote}</span></p>
      {/if}
    </div>
    <div class="shop">
      <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
        <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required /></div>
        <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required /></div>
        <div data-shop-status aria-live="polite"></div>
      </form>
      <div class="products">
        {#each shop.products as p (p.id)}
          <article class="card product" data-product={p.id}>
            <div class="product-top">
              <span class="product-tile">{#if p.imageUrl !== ''}<img src={p.imageUrl} alt="" />{:else}<Icon name="gift" />{/if}</span>
              <div class="product-body">
                <h3>{p.name}</h3>
                {#if p.description !== ''}<p class="muted">{p.description}</p>{/if}
              </div>
            </div>
            <div class="product-buy">
              <strong class="price">{formatMoney(p.price, p.currency)}</strong>
              <select class="input qty" id="qty-{p.id}" data-qty title={shop.quantity} aria-label="{shop.quantity}: {p.name}">
                {#each Array.from({ length: 10 }, (_, i) => i + 1) as q (q)}<option value={q}>{q}</option>{/each}
              </select>
              <button class="btn" type="button" data-buy={p.id}>{shop.buy}</button>
            </div>
          </article>
        {/each}
      </div>
    </div>
  </div>
</section>
{@html dataScript('kit-shop', shop.data)}
