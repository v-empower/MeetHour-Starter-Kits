// Shop panel (live shopping, fundraising): Buy sends an order for the product and quantity with the buyer's name and
// e-mail. Test payments are paid at once; with Stripe the page moves to Stripe Checkout and comes back here
// (?checkout=order). This device keeps its orders (id + private order token) and shows their status.
(function () {
  'use strict';
  const { api, fill, h, money, param } = window.Kit;
  const panel = document.querySelector('[data-shop]');
  const dataEl = document.getElementById('kit-shop');
  if (!panel || !dataEl) return;
  const shop = JSON.parse(dataEl.textContent); // { copy, pay, provider, vars }
  const f = (s) => fill(s, shop.vars || {});
  const form = panel.querySelector('[data-shop-buyer]');
  const status = panel.querySelector('[data-shop-status]');
  const KEY = 'kit-orders';
  let orders = [];
  let message = null;
  let checks = 0;

  function kept() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((o) => o && o.id && o.token); } catch (e) { return []; }
  }

  function keep(id, token) {
    const list = [{ id, token }, ...kept().filter((o) => o.id !== id)].slice(0, 5);
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* private mode */ }
  }

  function render() {
    status.replaceChildren(...[
      message,
      orders.length ? h('div', { class: 'list order-list' },
        h('strong', null, f(shop.copy.orders || 'Orders')),
        orders.map((o) => h('div', { class: 'order-row' },
          h('span', { class: 'who' }, h('span', null, `${o.productName} × ${o.quantity}`), h('span', { class: 'muted' }, money(o.amount, o.currency))),
          h('span', { class: o.status === 'paid' ? 'badge live' : 'badge wait' }, o.status === 'paid' ? shop.pay.paid : shop.pay.unpaid)))) : null,
    ].filter(Boolean)); // (null would show as "null")
  }

  /** Read this device's orders again (an unpaid Stripe order is checked with Stripe by the kit). */
  async function refresh() {
    const list = kept();
    const found = await Promise.all(list.map((o) => api(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null)));
    orders = found.filter(Boolean);
    if (param('checkout') === 'order' && orders.some((o) => o.status === 'unpaid')) {
      message = h('p', { class: 'muted', style: { margin: '0 0 10px' } }, shop.pay.back);
      if (checks++ < 15) setTimeout(refresh, 4000);
    } else if (param('checkout') === 'order' && orders.length) {
      message = h('div', { class: 'alert', role: 'status' }, f(shop.copy.ordered));
    }
    render();
  }

  async function buy(button) {
    const card = button.closest('[data-product]');
    const values = new FormData(form);
    const name = String(values.get('name') || '').trim();
    const email = String(values.get('email') || '').trim();
    if (!name || !email) {
      message = h('div', { class: 'alert error', role: 'alert' }, !name ? 'Please enter your name.' : 'Please enter your e-mail address.');
      render();
      form.querySelector(!name ? '#shop-name' : '#shop-email').focus();
      return;
    }
    button.disabled = true;
    try {
      const r = await api('/api/kit/orders', { method: 'POST', body: JSON.stringify({
        productId: card.dataset.product, quantity: Number(card.querySelector('[data-qty]').value || 1), name, email,
        returnUrl: `${location.origin}${location.pathname}?checkout=order`,
      }) });
      keep(r.order.id, r.orderToken);
      if (r.checkoutUrl) {
        message = h('p', { class: 'muted', style: { margin: '0 0 10px' } }, shop.pay.redirect);
        render();
        location.href = r.checkoutUrl;
        return;
      }
      orders = [r.order, ...orders.filter((o) => o.id !== r.order.id)].slice(0, 5);
      message = h('div', { class: 'alert', role: 'status' }, f(shop.copy.ordered));
      render();
    } catch (e) {
      message = h('div', { class: 'alert error', role: 'alert' }, e.message);
      render();
    }
    button.disabled = false;
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  for (const button of panel.querySelectorAll('[data-buy]')) button.addEventListener('click', () => buy(button));
  refresh();
})();
