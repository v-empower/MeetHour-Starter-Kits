<script setup>
// Orders (use cases that sell or take gifts): the latest 20, paid or not, with the buyer and the amount.
import { inject } from 'vue';
import { formatTime, money } from '../../lib/kit.js';

defineProps({ orders: { type: Array, default: () => [] } });
const { p, f, kit } = inject('host');
</script>

<template>
  <section class="card">
    <h2 style="font-size: 20px">{{ f(p.shop.orders || 'Orders') }}</h2>
    <p class="muted">The latest 20. Buyers pay on the home and meeting pages<template v-if="p.payProvider === 'stripe'"> with Stripe Checkout.</template><template v-else>: test payments, nothing is charged (set <code>STRIPE_SECRET_KEY</code> for real ones).</template></p>
    <p v-if="orders.length === 0" class="muted">{{ f(p.shop.empty || 'No orders yet.') }}</p>
    <div v-else class="list">
      <div v-for="o in orders" :key="o.id" class="row">
        <span class="who"><strong>{{ o.buyerName }}</strong><span class="muted">{{ o.productName }} × {{ o.quantity }} · {{ o.buyerEmail }}</span></span>
        <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
          <strong>{{ money(o.amount, o.currency) }}</strong>
          <span :class="o.status === 'paid' ? 'badge live' : 'badge wait'">{{ o.status === 'paid' ? (p.pay ? p.pay.paid : 'Paid') : (p.pay ? p.pay.unpaid : 'Not paid yet') }}</span>
          <span class="muted" style="font-size: 14px">{{ formatTime(o.createdAt, kit.timezone) }}</span>
        </span>
      </div>
    </div>
  </section>
</template>
