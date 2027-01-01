// The shop panel (use cases with payment.mode "products": live shopping sells products, fundraising takes gifts). The
// home page shows it as a section, the meeting page under the meeting (compact). Buy sends an order for the product and
// quantity with the buyer's name and e-mail (POST /api/kit/orders):
//  - test payments (no STRIPE_SECRET_KEY): the order is paid at once and nothing is charged; the panel says so;
//  - Stripe: the page moves to Stripe Checkout and comes back here with ?checkout=order.
// This device keeps its orders (id and private order token) and shows their status.
import { api, fill, go, html, icon, later, money, on, param, show, vars } from './kit.js';

const KEY = 'kit-orders';

/** This device's orders: [{ id, token }], newest first. */
function kept() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((/** @type {any} */ o) => o && o.id && o.token); } catch { return []; }
}

function keep(/** @type {string} */ id, /** @type {string} */ token) {
  const list = [{ id, token }, ...kept().filter((/** @type {any} */ o) => o.id !== id)].slice(0, 5);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ }
}

/**
 * Put the shop into root.
 * @param {Element} root
 * @param {any} kit  this kit's config
 * @param {{ compact?: boolean }} [o]
 */
export async function mountShop(root, kit, { compact = false } = {}) {
  const copy = kit.useCase.copy.shop || {};
  const pay = kit.useCase.copy.pay || {};
  const f = (/** @type {string} */ s) => fill(s, vars(kit));
  const quantity = f(copy.quantity || 'Quantity');
  let products;
  try {
    ({ products } = await api('/api/kit/products'));
  } catch (e) {
    show(root, html`<div class="alert error" role="alert">${/** @type {Error} */ (e).message}</div>`);
    return;
  }

  show(root, html`<section class="${compact ? 'shop-panel card' : 'section shop-section'}" id="shop" aria-labelledby="shop-title" data-shop>
    <div class="${compact ? '' : 'wrap'}">
      <div class="shop-head">
        <h2 id="shop-title">${f(copy.title || 'Shop')}</h2>
        ${kit.payments?.provider === 'test' ? html`<p class="pay-note">${icon('info', 16)}<span>${pay.test || 'Test payment: no money is taken.'}</span></p>` : null}
      </div>
      <div class="shop">
        <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
          <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
          <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
          <div data-shop-status aria-live="polite"></div>
        </form>
        <div class="products">
          ${products.map((/** @type {any} */ p) => html`<article class="card product" data-product="${p.id}">
            <div class="product-top">
              <span class="product-tile">${p.imageUrl ? html`<img src="${p.imageUrl}" alt="">` : icon('gift', 22)}</span>
              <div class="product-body">
                <h3>${p.name}</h3>
                ${p.description ? html`<p class="muted">${p.description}</p>` : null}
              </div>
            </div>
            <div class="product-buy">
              <strong class="price">${money(p.price, p.currency)}</strong>
              <select class="input qty" id="qty-${p.id}" data-qty title="${quantity}" aria-label="${quantity}: ${p.name}">
                ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((q) => html`<option value="${q}">${q}</option>`)}
              </select>
              <button class="btn" type="button" data-buy="${p.id}">${f(copy.buy || 'Buy')}</button>
            </div>
          </article>`)}
        </div>
      </div>
    </div>
  </section>`);

  const form = /** @type {HTMLFormElement} */ (root.querySelector('[data-shop-buyer]'));
  const status = /** @type {Element} */ (root.querySelector('[data-shop-status]'));
  /** @type {any[]} */
  let orders = [];
  let message = html``;
  let checks = 0;

  // The status under the buyer's details: a message, then this device's orders.
  const render = () => show(status, html`${message}${orders.length ? html`<div class="list order-list">
      <strong>${f(copy.orders || 'Orders')}</strong>
      ${orders.map((o) => html`<div class="order-row">
        <span class="who"><span>${o.productName} × ${o.quantity}</span><span class="muted">${money(o.amount, o.currency)}</span></span>
        <span class="${o.status === 'paid' ? 'badge live' : 'badge wait'}">${o.status === 'paid' ? pay.paid : pay.unpaid}</span>
      </div>`)}
    </div>` : null}`);

  // Read this device's orders again (an unpaid Stripe order is checked with Stripe by the kit). Back from Stripe
  // Checkout, keep looking for a minute until the payment shows.
  const refresh = async () => {
    const found = await Promise.all(kept().map((o) => api(`/api/kit/orders/${encodeURIComponent(o.id)}`, { headers: { 'X-Order-Token': o.token } })
      .then((r) => r.order).catch(() => null)));
    orders = found.filter(Boolean);
    if (param('checkout') === 'order' && orders.some((o) => o.status === 'unpaid')) {
      message = html`<p class="muted" style="margin: 0 0 10px">${pay.back}</p>`;
      if (checks++ < 15) later(4000, refresh);
    } else if (param('checkout') === 'order' && orders.length) {
      message = html`<div class="alert" role="status">${f(copy.ordered)}</div>`;
    }
    render();
  };

  const buy = async (/** @type {HTMLButtonElement} */ button) => {
    const card = /** @type {HTMLElement} */ (button.closest('[data-product]'));
    const values = new FormData(form);
    const name = String(values.get('name') || '').trim();
    const email = String(values.get('email') || '').trim();
    if (!name || !email) {
      message = html`<div class="alert error" role="alert">${!name ? 'Please enter your name.' : 'Please enter your e-mail address.'}</div>`;
      render();
      /** @type {HTMLElement} */ (form.querySelector(!name ? '#shop-name' : '#shop-email')).focus();
      return;
    }
    button.disabled = true;
    try {
      const r = await api('/api/kit/orders', { method: 'POST', body: JSON.stringify({
        productId: card.dataset.product, quantity: Number(/** @type {HTMLSelectElement} */ (card.querySelector('[data-qty]')).value || 1), name, email,
        returnUrl: `${location.origin}${location.pathname}?checkout=order`,
      }) });
      keep(r.order.id, r.orderToken);
      if (r.checkoutUrl) {
        message = html`<p class="muted" style="margin: 0 0 10px">${pay.redirect}</p>`;
        render();
        go(r.checkoutUrl);
        return;
      }
      orders = [r.order, ...orders.filter((o) => o.id !== r.order.id)].slice(0, 5);
      message = html`<div class="alert" role="status">${f(copy.ordered)}</div>`;
      render();
    } catch (e) {
      message = html`<div class="alert error" role="alert">${/** @type {Error} */ (e).message}</div>`;
      render();
    }
    button.disabled = false;
  };

  form.addEventListener('submit', (e) => e.preventDefault());
  on(root, 'click', '[data-buy]', buy);
  await refresh();
}
