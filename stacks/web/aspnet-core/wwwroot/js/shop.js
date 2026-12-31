// Shop (live shopping) or gifts (fundraising): pick a product, give a name and e-mail, pay (Stripe Checkout or test
// payments). Orders are remembered on this device with their private token so their status shows here. The home page
// mounts it from #kit-shop; the meeting page (visit.js) mounts it under the meeting, compact, with the guest's name.
(function () {
  'use strict';
  const { api, fill, h, money } = window.Kit;
  const KEY = 'kit-orders';

  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }

  /** opts: { copy, pay, provider, icon (the product tile's icon markup, from the server), compact?, prefill?: { name, email } } */
  function mount(root, opts) {
    const copy = opts.copy || {};
    const pay = opts.pay || {};
    const provider = opts.provider;
    const prefill = opts.prefill || {};
    const f = (s, v = {}) => fill(s, v);
    let products = null;
    let picked = null;
    let orders = [];
    let busy = false;
    let error = '';

    async function refreshOrders() {
      const list = await Promise.all(saved().slice(-5).map((o) => api(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } })
        .then((r) => r.order).catch(() => null)));
      orders = list.filter(Boolean).reverse();
      render();
    }

    async function buy(e) {
      e.preventDefault();
      if (!picked) return;
      const form = new FormData(e.currentTarget);
      busy = true;
      error = '';
      render();
      try {
        const r = await api('/api/kit/orders', {
          method: 'POST',
          body: JSON.stringify({ productId: picked.id, quantity: Number(form.get('quantity') || 1), name: form.get('name'), email: form.get('email'), returnUrl: location.href }),
        });
        try { localStorage.setItem(KEY, JSON.stringify([...saved(), { id: r.order.id, token: r.orderToken }].slice(-20))); } catch (err) { /* private mode */ }
        if (r.checkoutUrl) { location.assign(r.checkoutUrl); return; }
        picked = null;
        await refreshOrders();
      } catch (err) {
        error = err.message;
      }
      busy = false;
      render();
    }

    function tile(p) {
      const ico = h('span', { class: 'ico', 'aria-hidden': 'true' });
      if (p.imageUrl) ico.append(h('img', { src: p.imageUrl, alt: '' }));
      else ico.innerHTML = opts.icon || ''; // server-rendered Feather icon, never user input
      return ico;
    }

    function orderForm(kept) {
      const value = (name, fallback) => (kept && kept[name] != null ? String(kept[name]) : fallback);
      return h('form', { class: 'card order-form', onsubmit: buy },
        h('h3', null, `${picked.name} · ${money(picked.price, picked.currency)}`),
        h('div', { class: 'order-fields' },
          h('div', { class: 'field' }, h('label', { for: 'o-name' }, 'Your name'),
            h('input', { class: 'input', id: 'o-name', name: 'name', required: true, maxlength: '60', value: value('name', prefill.name), autocomplete: 'name' })),
          h('div', { class: 'field' }, h('label', { for: 'o-email' }, 'E-mail'),
            h('input', { class: 'input', id: 'o-email', name: 'email', type: 'email', required: true, value: value('email', prefill.email), autocomplete: 'email' })),
          h('div', { class: 'field' }, h('label', { for: 'o-qty' }, f(copy.quantity)),
            h('input', { class: 'input', id: 'o-qty', name: 'quantity', type: 'number', min: '1', max: '10', value: value('quantity', '1') }))),
        h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
          h('button', { class: 'btn', type: 'submit', disabled: busy },
            busy && provider === 'stripe' ? f(pay.redirect) : f(pay.button, { amount: money(picked.price, picked.currency) })),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { picked = null; render(); } }, 'Cancel')));
    }

    function ordersList() {
      return h('div', { class: 'list', style: { marginTop: '16px' }, 'aria-live': 'polite' },
        orders.map((o) => h('div', { class: 'row' },
          h('span', { class: 'who' }, h('strong', null, `${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`), h('span', { class: 'muted' }, money(o.amount, o.currency))),
          h('span', { class: o.status === 'paid' ? 'badge live' : 'badge wait' }, o.status === 'paid' ? f(pay.paid) : f(pay.unpaid)))),
        orders.some((o) => o.status === 'paid') ? h('p', { class: 'muted', style: { margin: '0' } }, f(copy.ordered)) : null);
    }

    function render() {
      if (!products) {
        root.replaceChildren(...(error ? [h('div', { class: 'alert error', role: 'alert' }, error)] : []));
        return;
      }
      // What was typed in the order form stays when the panel is drawn again (busy, orders refreshed).
      const open = root.querySelector('form.order-form');
      const kept = open ? Object.fromEntries(new FormData(open)) : null;
      root.replaceChildren(h('section', { class: opts.compact ? 'shop compact' : 'shop', 'aria-labelledby': 'shop-title' },
        h('h2', { id: 'shop-title', style: opts.compact ? { fontSize: '20px' } : null }, f(copy.title)),
        provider === 'test' ? h('p', { class: 'pay-test', style: { marginTop: '0' } }, f(pay.test)) : null,
        h('div', { class: 'products' }, products.map((p) => h('article', { class: picked && picked.id === p.id ? 'product card picked' : 'product card' },
          tile(p),
          h('h3', null, p.name),
          p.description ? h('p', { class: 'muted' }, p.description) : null,
          h('div', { class: 'product-foot' },
            h('strong', null, money(p.price, p.currency)),
            h('button', { class: 'btn small', type: 'button', 'aria-pressed': Boolean(picked && picked.id === p.id), onclick: () => { picked = p; render(); } }, f(copy.buy)))))),
        picked ? orderForm(kept) : null,
        error ? h('div', { class: 'alert error', role: 'alert' }, error) : null,
        orders.length ? ordersList() : null));
    }

    api('/api/kit/products').then((r) => { products = r.products; render(); }).catch((e) => { error = e.message; render(); });
    refreshOrders();
  }

  window.KitShop = { mount };
  const data = document.getElementById('kit-shop');
  const target = document.querySelector('[data-shop-root]');
  if (data && target) mount(target, JSON.parse(data.textContent));
})();
