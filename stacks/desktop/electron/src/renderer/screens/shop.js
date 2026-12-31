// The shop (live shopping, fundraising: payment.mode "products"), on the home screen and beside the meeting: the kit's
// products (GET /api/kit/products), an order form (name, e-mail, quantity) that places the order (POST /api/kit/orders),
// and this computer's orders with their status (GET /api/kit/orders/{id}; the order tokens stay in the main process).
// Test payments are paid at once; with Stripe the app opens Checkout in the system browser and asks for the orders
// again when the window comes back to the front.
import { errorMessage } from '../../shared/api.js';
import { formatTime } from '../../shared/fill.js';
import { buyerPrefill, buyerProblem, clampQuantity, formatMoney, MAX_QUANTITY, orderOutcome, ordersToRefresh } from '../../shared/features.js';
import { shopModel } from '../../shared/screens.js';
import { api, desktop } from '../bridge.js';
import { state } from '../state.js';
import { alertBox, badge, busy, button, card, field, h, icon, loading, mount, muted } from '../dom.js';
import { loadProblem } from '../problems.js';

/** @returns {{ el: HTMLElement, prefill: (buyer: { name?: string, email?: string } | null) => void }} */
export function shopPanel(ctx, { prefill = null, compact = false } = {}) {
  const u = state.kit.useCase;
  const el = h('div', { class: `shop-panel${compact ? ' compact' : ''}`, 'data-testid': 'shop' });
  const list = h('div', { class: 'products' });
  const ordersBox = h('div');
  const note = h('div', { 'aria-live': 'polite' });
  let buyer = buyerPrefill(prefill);
  let products = null;
  let open = null;
  let away = false;
  let m = shopModel(u, state.payments, []);

  const setNote = (text, tone) => mount(note, alertBox(text, tone, 'shop-note'));

  async function loadProducts() {
    mount(list, loading());
    try {
      products = (await api.products()).products ?? [];
      m = shopModel(u, state.payments, products);
      drawProducts();
    } catch (e) {
      if (ctx.alive()) mount(list, loadProblem(e, loadProducts, ctx.go));
    }
  }

  async function refreshOrders() {
    try {
      const orders = await api.orders();
      if (!ordersToRefresh(orders).length) away = false;
      if (ctx.alive()) drawOrders(orders);
    } catch {
      /* the products panel shows the problem */
    }
  }

  function drawProducts() {
    if (!products.length) return mount(list, muted('Nothing on offer right now.'));
    mount(list, products.map((p, i) => {
      const item = m.items[i];
      const tile = h('div', { class: 'product-tile' }, p.imageUrl && /^https?:\/\//.test(p.imageUrl) ? h('img', { src: p.imageUrl, alt: '' }) : icon(state.kit.theme.icon || 'gift'));
      const body = card({ class: 'product', 'data-testid': `product-${p.id}` },
        h('div', { class: 'product-top' }, tile, h('div', { class: 'product-body' }, h('h3', null, item.name), item.description ? h('p', { class: 'muted' }, item.description) : null)),
        h('div', { class: 'product-buy' }, h('strong', { class: 'price' }, item.price),
          open === p.id ? null : button(m.buy, () => { open = p.id; setNote(''); drawProducts(); }, { variant: 'secondary', ariaLabel: item.buyLabel, testId: `buy-open-${p.id}` })));
      if (open === p.id) body.append(orderForm(p));
      return body;
    }));
  }

  function orderForm(p) {
    const error = h('div');
    const name = field(m.nameLabel, { value: buyer.name, autocomplete: 'name', maxLength: 60, testId: 'order-name' });
    const email = field(m.emailLabel, { kind: 'email', value: buyer.email, autocomplete: 'email', testId: 'order-email' });
    const qty = h('select', { class: 'input qty', 'aria-label': m.quantity, 'data-testid': 'order-quantity' },
      Array.from({ length: MAX_QUANTITY }, (_, i) => h('option', { value: String(i + 1) }, String(i + 1))));
    const submit = button(m.orderButton(p, 1), null, { testId: `buy-${p.id}` });
    qty.addEventListener('change', () => { submit.textContent = m.orderButton(p, Number(qty.value)); });
    submit.addEventListener('click', () => busy(submit, async () => {
      mount(error);
      buyer = { name: name.input.value, email: email.input.value };
      const problem = buyerProblem(buyer);
      if (problem) return mount(error, alertBox(problem, 'error'));
      try {
        const r = await api.order({ productId: p.id, quantity: clampQuantity(Number(qty.value)), name: buyer.name.trim(), email: buyer.email.trim() });
        const out = orderOutcome(r);
        open = null;
        drawProducts();
        if (out.kind === 'paid') setNote(m.ordered);
        else if (out.kind === 'checkout') {
          setNote(m.redirect);
          away = true;
          await desktop.openExternal(out.url);
          setNote(m.back);
        } else setNote(m.unpaid);
        await refreshOrders();
      } catch (e) {
        mount(error, alertBox(errorMessage(e), 'error'));
      }
    }));
    return h('div', { class: 'order-form', 'data-testid': 'order-form' },
      error, name.el, email.el,
      h('div', { class: 'field' }, h('label', null, m.quantity), qty),
      h('div', { class: 'actions' }, submit, button('Cancel', () => { open = null; drawProducts(); }, { variant: 'ghost', small: true })));
  }

  function drawOrders(orders) {
    if (!orders.length) return mount(ordersBox);
    const unpaid = ordersToRefresh(orders).length > 0;
    const refresh = unpaid ? button('Refresh', () => busy(refresh, refreshOrders), { variant: 'ghost', small: true, icon: 'refresh-cw' }) : null;
    mount(ordersBox, card({ class: 'shop-orders', 'data-testid': 'device-orders' },
      h('h3', null, m.ordersTitle),
      h('div', { class: 'list order-list' }, orders.map((o) => h('div', { class: 'order-row' },
        h('div', { class: 'who' }, h('strong', null, `${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`), h('span', { class: 'muted' }, `${formatMoney(o.amount, o.currency)} · ${formatTime(o.createdAt)}`)),
        badge(o.status === 'paid' ? m.paid : m.unpaid, o.status === 'paid' ? 'live' : 'wait')))),
      unpaid ? muted(m.back) : null,
      refresh));
  }

  mount(el,
    h('div', { class: 'shop-head' }, h('h2', null, m.title), m.testNotice ? h('p', { class: 'pay-note', 'data-testid': 'test-notice' }, h('span', null, icon('info', 16)), h('span', null, m.testNotice)) : null),
    note, list, ordersBox);
  loadProducts();
  refreshOrders();
  ctx.onFocus(() => { if (away) refreshOrders(); });

  return {
    el,
    prefill(from) {
      const p = buyerPrefill(from);
      buyer = { name: buyer.name || p.name, email: buyer.email || p.email };
    },
  };
}
