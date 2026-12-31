<script setup>
// Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
// (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with
// their status. Test payments are paid at once and the panel says nothing is charged; with Stripe the page moves to
// Stripe Checkout and comes back here (?checkout=order), where the orders are read again.
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { usePage } from '@inertiajs/vue3';
import { api, fill, keepOrder, keptOrders, money, param } from '../lib/kit.js';

const props = defineProps({ shop: { type: Object, required: true }, compact: { type: Boolean, default: false } });
const vars = usePage().props.kit?.vars ?? {};
const f = (s) => fill(s, vars);
const buyer = reactive({ name: '', email: '' });
const quantity = reactive(Object.fromEntries(props.shop.products.map((p) => [p.id, 1])));
const orders = ref([]);
const message = ref(null); // { kind: 'error' | 'done' | 'note', text }
const busy = ref('');
const nameInput = ref(null);
const emailInput = ref(null);
let checks = 0;
let timer = null;

/** Read this device's orders again (an unpaid Stripe order is checked with Stripe by the kit). */
async function refresh() {
  const found = await Promise.all(keptOrders().map((o) => api(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null)));
  orders.value = found.filter(Boolean);
  if (param('checkout') === 'order' && orders.value.some((o) => o.status === 'unpaid')) {
    message.value = { kind: 'note', text: props.shop.pay.back };
    if (checks++ < 15) timer = setTimeout(refresh, 4000);
  } else if (param('checkout') === 'order' && orders.value.length) {
    message.value = { kind: 'done', text: f(props.shop.copy.ordered) };
  }
}

async function buy(product) {
  const name = buyer.name.trim();
  const email = buyer.email.trim();
  if (!name || !email) {
    message.value = { kind: 'error', text: !name ? 'Please enter your name.' : 'Please enter your e-mail address.' };
    (!name ? nameInput : emailInput).value?.focus();
    return;
  }
  busy.value = product.id;
  try {
    const r = await api('/api/kit/orders', { method: 'POST', body: JSON.stringify({
      productId: product.id, quantity: Number(quantity[product.id] || 1), name, email,
      returnUrl: `${window.location.origin}${window.location.pathname}?checkout=order`,
    }) });
    keepOrder(r.order.id, r.orderToken);
    if (r.checkoutUrl) {
      message.value = { kind: 'note', text: props.shop.pay.redirect };
      window.location.href = r.checkoutUrl;
      return;
    }
    orders.value = [r.order, ...orders.value.filter((o) => o.id !== r.order.id)].slice(0, 5);
    message.value = { kind: 'done', text: f(props.shop.copy.ordered) };
  } catch (e) {
    message.value = { kind: 'error', text: e.message };
  }
  busy.value = '';
}

onMounted(refresh);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <section :class="compact ? 'shop-panel card' : 'section shop-section'" id="shop" aria-labelledby="shop-title" data-shop>
    <div :class="compact ? '' : 'wrap'">
      <div class="shop-head">
        <h2 id="shop-title">{{ f(shop.copy.title || 'Shop') }}</h2>
        <p v-if="shop.provider === 'test'" class="pay-note"><span v-html="shop.icons.info"></span><span>{{ shop.pay.test || 'Test payment: no money is taken.' }}</span></p>
      </div>
      <div class="shop">
        <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details" @submit.prevent>
          <div class="field"><label for="shop-name">Your name</label><input ref="nameInput" v-model="buyer.name" class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
          <div class="field"><label for="shop-email">E-mail</label><input ref="emailInput" v-model="buyer.email" class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
          <div data-shop-status aria-live="polite">
            <div v-if="message && message.kind === 'error'" class="alert error" role="alert">{{ message.text }}</div>
            <div v-else-if="message && message.kind === 'done'" class="alert" role="status">{{ message.text }}</div>
            <p v-else-if="message" class="muted" style="margin: 0 0 10px">{{ message.text }}</p>
            <div v-if="orders.length" class="list order-list">
              <strong>{{ f(shop.copy.orders || 'Orders') }}</strong>
              <div v-for="o in orders" :key="o.id" class="order-row">
                <span class="who"><span>{{ o.productName }} × {{ o.quantity }}</span><span class="muted">{{ money(o.amount, o.currency) }}</span></span>
                <span :class="o.status === 'paid' ? 'badge live' : 'badge wait'">{{ o.status === 'paid' ? shop.pay.paid : shop.pay.unpaid }}</span>
              </div>
            </div>
          </div>
        </form>
        <div class="products">
          <article v-for="p in shop.products" :key="p.id" class="card product" :data-product="p.id">
            <div class="product-top">
              <span v-if="p.imageUrl" class="product-tile"><img :src="p.imageUrl" alt=""></span>
              <span v-else class="product-tile" v-html="shop.icons.product"></span>
              <div class="product-body">
                <h3>{{ p.name }}</h3>
                <p v-if="p.description" class="muted">{{ p.description }}</p>
              </div>
            </div>
            <div class="product-buy">
              <strong class="price">{{ money(p.price, p.currency) }}</strong>
              <select v-model.number="quantity[p.id]" class="input qty" :id="`qty-${p.id}`" data-qty :title="f(shop.copy.quantity || 'Quantity')" :aria-label="`${f(shop.copy.quantity || 'Quantity')}: ${p.name}`">
                <option v-for="q in 10" :key="q" :value="q">{{ q }}</option>
              </select>
              <button class="btn" type="button" :data-buy="p.id" :disabled="busy === p.id" @click="buy(p)">{{ f(shop.copy.buy || 'Buy') }}</button>
            </div>
          </article>
        </div>
      </div>
    </div>
  </section>
</template>
