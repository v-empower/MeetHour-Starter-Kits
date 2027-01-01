<script setup lang="ts">
// Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay (Stripe
// Checkout or test payments). Orders are remembered on this device with their private token so their status shows here.
import { onMounted, ref } from 'vue';
import Icon from './Icon.vue';
import { api } from '../kit';
import { fillWith, formatMoney } from '../../shared/fill';

interface Product { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }
interface Order { id: string; productName: string; quantity: number; amount: number; currency: string; status: 'unpaid' | 'paid' }
const KEY = 'kit-orders';

const props = withDefaults(defineProps<{
  copy: Record<string, string>; pay: Record<string, string>; provider: 'stripe' | 'test'; compact?: boolean; prefill?: { name?: string; email?: string }; icon?: string;
}>(), { compact: false, prefill: () => ({}), icon: 'shopping-bag' });

const products = ref<Product[] | null>(null);
const picked = ref<Product | null>(null);
const orders = ref<Order[]>([]);
const busy = ref(false);
const error = ref('');
const f = (s?: string, v: Record<string, string> = {}) => fillWith(s, v);

function saved(): { id: string; token: string }[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

async function refreshOrders() {
  const list = await Promise.all(saved().slice(-5).map((o) => api<{ order: Order }>(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null)));
  orders.value = list.filter(Boolean).reverse() as Order[];
}

onMounted(() => {
  api<{ products: Product[] }>('/api/kit/products').then((r) => { products.value = r.products; }).catch((e) => { error.value = e.message; });
  refreshOrders();
});

async function buy(e: Event) {
  if (!picked.value) return;
  const form = new FormData(e.currentTarget as HTMLFormElement);
  busy.value = true;
  error.value = '';
  try {
    const r = await api<{ order: Order; orderToken: string; checkoutUrl?: string }>('/api/kit/orders', {
      method: 'POST',
      body: JSON.stringify({ productId: picked.value.id, quantity: Number(form.get('quantity') || 1), name: form.get('name'), email: form.get('email'), returnUrl: window.location.href }),
    });
    localStorage.setItem(KEY, JSON.stringify([...saved(), { id: r.order.id, token: r.orderToken }].slice(-20)));
    if (r.checkoutUrl) { window.location.assign(r.checkoutUrl); return; }
    picked.value = null;
    await refreshOrders();
  } catch (err) {
    error.value = (err as Error).message;
  }
  busy.value = false;
}
</script>

<template>
  <div v-if="!products && error" class="alert error" role="alert">{{ error }}</div>
  <section v-else-if="products" :class="compact ? 'shop compact' : 'shop'" aria-labelledby="shop-title">
    <h2 id="shop-title" :style="{ fontSize: compact ? '20px' : undefined }">{{ f(copy.title) }}</h2>
    <p v-if="provider === 'test'" class="pay-test" style="margin-top: 0">{{ f(pay.test) }}</p>
    <div class="products">
      <article v-for="p in products" :key="p.id" :class="picked?.id === p.id ? 'product card picked' : 'product card'">
        <span class="ico" aria-hidden="true"><img v-if="p.imageUrl" :src="p.imageUrl" alt=""><Icon v-else :name="icon" /></span>
        <h3>{{ p.name }}</h3>
        <p v-if="p.description" class="muted">{{ p.description }}</p>
        <div class="product-foot">
          <strong>{{ formatMoney(p.price, p.currency) }}</strong>
          <button class="btn small" :aria-pressed="picked?.id === p.id" @click="picked = p">{{ f(copy.buy) }}</button>
        </div>
      </article>
    </div>
    <form v-if="picked" class="card order-form" @submit.prevent="buy">
      <h3>{{ picked.name }} · {{ formatMoney(picked.price, picked.currency) }}</h3>
      <div class="order-fields">
        <div class="field"><label for="o-name">Your name</label><input id="o-name" class="input" name="name" required maxlength="60" :value="props.prefill.name" autocomplete="name"></div>
        <div class="field"><label for="o-email">E-mail</label><input id="o-email" class="input" name="email" type="email" required :value="props.prefill.email" autocomplete="email"></div>
        <div class="field"><label for="o-qty">{{ f(copy.quantity) }}</label><input id="o-qty" class="input" name="quantity" type="number" min="1" max="10" value="1"></div>
      </div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap">
        <button class="btn" type="submit" :disabled="busy">{{ busy && provider === 'stripe' ? f(pay.redirect) : f(pay.button, { amount: formatMoney(picked.price, picked.currency) }) }}</button>
        <button class="btn ghost" type="button" @click="picked = null">Cancel</button>
      </div>
    </form>
    <div v-if="error" class="alert error" role="alert">{{ error }}</div>
    <div v-if="orders.length" class="list" style="margin-top: 16px" aria-live="polite">
      <div v-for="o in orders" :key="o.id" class="row">
        <span class="who"><strong>{{ o.productName }}{{ o.quantity > 1 ? ` × ${o.quantity}` : '' }}</strong><span class="muted">{{ formatMoney(o.amount, o.currency) }}</span></span>
        <span :class="o.status === 'paid' ? 'badge live' : 'badge wait'">{{ o.status === 'paid' ? f(pay.paid) : f(pay.unpaid) }}</span>
      </div>
      <p v-if="orders.some((o) => o.status === 'paid')" class="muted" style="margin: 0">{{ f(copy.ordered) }}</p>
    </div>
  </section>
</template>
