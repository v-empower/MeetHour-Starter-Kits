// Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay (Stripe
// Checkout or test payments). Orders are remembered on this device with their private token so their status shows here.
// Kit.shop({ copy, pay, provider, compact, prefill, iconSvg }) builds the shop; the home page's #shop-root gets one.
(function () {
  'use strict';
  const { api, fill, h, money } = window.Kit;
  const KEY = 'kit-orders';
  const f = (s, v = {}) => fill(s, v);

  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }

  function shop(o) {
    const copy = o.copy || {};
    const pay = o.pay || {};
    const prefill = o.prefill || {};
    const stripe = o.provider === 'stripe';
    const root = h('section', { class: o.compact ? 'shop compact' : 'shop', 'aria-labelledby': 'shop-title' });
    const formHost = h('div');
    const errorHost = h('div');
    const ordersHost = h('div');
    let productsEl = null;
    let picked = null;

    const showError = (message) => errorHost.replaceChildren(message ? h('div', { class: 'alert error', role: 'alert' }, message) : '');

    async function refreshOrders() {
      const list = await Promise.all(saved().slice(-5).map((s) => api(`/api/kit/orders/${s.id}`, { headers: { 'X-Order-Token': s.token } })
        .then((r) => r.order).catch(() => null)));
      const orders = list.filter(Boolean).reverse();
      ordersHost.replaceChildren(orders.length ? h('div', { class: 'list', style: { marginTop: '16px' }, 'aria-live': 'polite' },
        orders.map((x) => h('div', { class: 'row' },
          h('span', { class: 'who' }, h('strong', null, `${x.productName}${x.quantity > 1 ? ` × ${x.quantity}` : ''}`), h('span', { class: 'muted' }, money(x.amount, x.currency))),
          h('span', { class: x.status === 'paid' ? 'badge live' : 'badge wait' }, x.status === 'paid' ? f(pay.paid) : f(pay.unpaid)))),
        orders.some((x) => x.status === 'paid') ? h('p', { class: 'muted', style: { margin: '0' } }, f(copy.ordered)) : null) : '');
    }

    function pick(product) {
      picked = product;
      for (const card of productsEl.querySelectorAll('[data-product]')) {
        const on = Boolean(picked) && card.dataset.product === picked.id;
        card.className = on ? 'product card picked' : 'product card';
        card.querySelector('button').setAttribute('aria-pressed', String(on));
      }
      formHost.replaceChildren(picked ? orderForm(picked) : '');
    }

    function orderForm(p) {
      const price = money(p.price, p.currency);
      const field = (id, label, input) => h('div', { class: 'field' }, h('label', { for: id }, label), input);
      const submit = h('button', { class: 'btn', type: 'submit' }, f(pay.button, { amount: price }));
      const form = h('form', { class: 'card order-form' },
        h('h3', null, `${p.name} · ${price}`),
        h('div', { class: 'order-fields' },
          field('o-name', 'Your name', h('input', { class: 'input', id: 'o-name', name: 'name', required: true, maxlength: '60', value: prefill.name || null, autocomplete: 'name' })),
          field('o-email', 'E-mail', h('input', { class: 'input', id: 'o-email', name: 'email', type: 'email', required: true, value: prefill.email || null, autocomplete: 'email' })),
          field('o-qty', f(copy.quantity), h('input', { class: 'input', id: 'o-qty', name: 'quantity', type: 'number', min: '1', max: '10', value: '1' }))),
        h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
          submit,
          h('button', { class: 'btn ghost', type: 'button', onclick: () => pick(null) }, 'Cancel')));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const values = new FormData(form);
        submit.disabled = true;
        if (stripe) submit.textContent = f(pay.redirect);
        showError('');
        try {
          const r = await api('/api/kit/orders', {
            method: 'POST',
            body: JSON.stringify({ productId: p.id, quantity: Number(values.get('quantity') || 1), name: values.get('name'), email: values.get('email'), returnUrl: location.href }),
          });
          localStorage.setItem(KEY, JSON.stringify([...saved(), { id: r.order.id, token: r.orderToken }].slice(-20)));
          if (r.checkoutUrl) { location.assign(r.checkoutUrl); return; }
          pick(null);
          await refreshOrders();
        } catch (err) {
          showError(err.message);
          submit.disabled = false;
          submit.textContent = f(pay.button, { amount: price });
        }
      });
      return form;
    }

    api('/api/kit/products').then((r) => {
      productsEl = h('div', { class: 'products' }, r.products.map((p) => {
        const ico = h('span', { class: 'ico', 'aria-hidden': 'true' }, p.imageUrl ? h('img', { src: p.imageUrl, alt: '' }) : null);
        if (!p.imageUrl && o.iconSvg) ico.innerHTML = o.iconSvg; // a Feather icon from the server
        return h('article', { class: 'product card', 'data-product': p.id },
          ico,
          h('h3', null, p.name),
          p.description ? h('p', { class: 'muted' }, p.description) : null,
          h('div', { class: 'product-foot' },
            h('strong', null, money(p.price, p.currency)),
            h('button', { class: 'btn small', type: 'button', 'aria-pressed': false, onclick: () => pick(p) }, f(copy.buy))));
      }));
      root.replaceChildren(
        h('h2', { id: 'shop-title', style: o.compact ? { fontSize: '20px' } : null }, f(copy.title)),
        o.provider === 'test' ? h('p', { class: 'pay-test', style: { marginTop: '0' } }, f(pay.test)) : null,
        productsEl, formHost, errorHost, ordersHost);
      refreshOrders();
    }).catch((e) => root.replaceChildren(h('div', { class: 'alert error', role: 'alert' }, e.message)));
    return root;
  }

  window.Kit.shop = shop;
  const home = document.getElementById('shop-root');
  const data = window.Kit.data();
  if (home && data.shop) home.replaceChildren(shop(data.shop));
})();
