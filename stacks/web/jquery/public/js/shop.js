// Shop panel (payment mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
// (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with their
// status. Buy sends an order for the product and quantity. Test payments are paid at once; with Stripe the page moves
// to Stripe Checkout and comes back here (?checkout=order). This device keeps its orders (id + private order token).
// Kit.shop(kit, { compact }) builds the panel: the home page shows it full width, the meeting page under the meeting.
(function ($) {
  'use strict';
  const { api, el, icon, money, param } = window.Kit;
  const KEY = 'kit-orders';

  function kept() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((o) => o && o.id && o.token); } catch (e) { return []; }
  }

  function keep(id, token) {
    const list = [{ id, token }, ...kept().filter((o) => o.id !== id)].slice(0, 5);
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* private mode */ }
  }

  function shop(kit, options) {
    const compact = Boolean(options && options.compact);
    const f = kit.f;
    const copy = kit.copy.shop || {};
    const pay = kit.copy.pay || {};
    const quantity = f(copy.quantity || 'Quantity');
    let orders = [];
    let message = null;
    let checks = 0;

    const $status = el('div', { 'data-shop-status': '', 'aria-live': 'polite' });
    const $form = el('form', { class: 'card shop-buyer', 'data-shop-buyer': '', novalidate: true, 'aria-label': 'Your details' },
      el('div', { class: 'field' }, el('label', { for: 'shop-name' }, 'Your name'),
        el('input', { class: 'input', id: 'shop-name', name: 'name', autocomplete: 'name', maxlength: '60', required: true })),
      el('div', { class: 'field' }, el('label', { for: 'shop-email' }, 'E-mail'),
        el('input', { class: 'input', id: 'shop-email', name: 'email', type: 'email', autocomplete: 'email', required: true })),
      $status);
    const $products = el('div', { class: 'products' }, el('p', { class: 'muted' }, 'Loading…'));
    const $panel = el('section', { class: compact ? 'shop-panel card' : 'section shop-section', id: 'shop', 'aria-labelledby': 'shop-title', 'data-shop': '' },
      el('div', { class: compact ? null : 'wrap' },
        el('div', { class: 'shop-head' },
          el('h2', { id: 'shop-title' }, f(copy.title || 'Shop')),
          kit.payments.provider === 'test' ? el('p', { class: 'pay-note' }, icon('info', 16), el('span', null, pay.test || 'Test payment: no money is taken.')) : null),
        el('div', { class: 'shop' }, $form, $products)));

    function render() {
      $status.empty().append(message, orders.length ? el('div', { class: 'list order-list' },
        el('strong', null, f(copy.orders || 'Orders')),
        orders.map((o) => el('div', { class: 'order-row' },
          el('span', { class: 'who' }, el('span', null, `${o.productName} × ${o.quantity}`), el('span', { class: 'muted' }, money(o.amount, o.currency))),
          el('span', { class: o.status === 'paid' ? 'badge live' : 'badge wait' }, o.status === 'paid' ? pay.paid : pay.unpaid)))) : null);
    }

    /** Read this device's orders again (an unpaid Stripe order is checked with Stripe by the kit). */
    function refresh() {
      return Promise.all(kept().map((o) => api(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null))).then((found) => {
        orders = found.filter(Boolean);
        if (param('checkout') === 'order' && orders.some((o) => o.status === 'unpaid')) {
          message = el('p', { class: 'muted', css: { margin: '0 0 10px' } }, pay.back);
          if (checks++ < 15) setTimeout(refresh, 4000);
        } else if (param('checkout') === 'order' && orders.length) {
          message = el('div', { class: 'alert', role: 'status' }, f(copy.ordered));
        }
        render();
      });
    }

    function buy($button) {
      const $card = $button.closest('[data-product]');
      const name = String($form.find('#shop-name').val() || '').trim();
      const email = String($form.find('#shop-email').val() || '').trim();
      if (!name || !email) {
        message = el('div', { class: 'alert error', role: 'alert' }, !name ? 'Please enter your name.' : 'Please enter your e-mail address.');
        render();
        $form.find(!name ? '#shop-name' : '#shop-email').trigger('focus');
        return;
      }
      $button.prop('disabled', true);
      api('/api/kit/orders', { method: 'POST', body: {
        productId: $card.attr('data-product'), quantity: Number($card.find('[data-qty]').val() || 1), name, email,
        returnUrl: `${location.origin}${location.pathname}?checkout=order`,
      } }).then((r) => {
        keep(r.order.id, r.orderToken);
        if (r.checkoutUrl) {
          message = el('p', { class: 'muted', css: { margin: '0 0 10px' } }, pay.redirect);
          render();
          Kit.go(r.checkoutUrl);
          return;
        }
        orders = [r.order, ...orders.filter((o) => o.id !== r.order.id)].slice(0, 5);
        message = el('div', { class: 'alert', role: 'status' }, f(copy.ordered));
        render();
        $button.prop('disabled', false);
      }).catch((e) => {
        message = el('div', { class: 'alert error', role: 'alert' }, e.message);
        render();
        $button.prop('disabled', false);
      });
    }

    api('/api/kit/products').then((r) => {
      $products.empty().append(r.products.map((p) => el('article', { class: 'card product', 'data-product': p.id },
        el('div', { class: 'product-top' },
          el('span', { class: 'product-tile' }, p.imageUrl ? el('img', { src: p.imageUrl, alt: '' }) : icon('gift', 22)),
          el('div', { class: 'product-body' },
            el('h3', null, p.name),
            p.description ? el('p', { class: 'muted' }, p.description) : null)),
        el('div', { class: 'product-buy' },
          el('strong', { class: 'price' }, money(p.price, p.currency)),
          el('select', { class: 'input qty', id: `qty-${p.id}`, 'data-qty': '', title: quantity, 'aria-label': `${quantity}: ${p.name}` },
            [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((q) => el('option', { value: String(q) }, String(q)))),
          el('button', { class: 'btn', type: 'button', 'data-buy': p.id, on: { click: (e) => buy($(e.currentTarget)) } }, f(copy.buy || 'Buy'))))));
    }).catch((e) => $products.empty().append(el('div', { class: 'alert error', role: 'alert' }, e.message)));

    $form.on('submit', (e) => e.preventDefault());
    refresh();
    return $panel;
  }

  window.Kit.shop = shop;
})(jQuery);
