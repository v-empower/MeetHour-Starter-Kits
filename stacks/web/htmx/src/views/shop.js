// Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
// (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this browser's orders with their
// status. Buy posts to /shop/orders (htmx) and the answer replaces the status box. Test payments say so; with Stripe the
// answer opens its payment page and Stripe sends the buyer back with ?checkout=order, where the box checks the orders
// again every 4 seconds for a minute.
import { fill } from '../lib/kit.js';
import { icon } from '../lib/icon.js';
import { formatMoney } from '../lib/money.js';
import { attrs, html, raw } from './html.js';

/**
 * @typedef {{ id: string, name: string, description: string, price: number, currency: string, imageUrl: string }} Product
 * @typedef {{ id: string, productName: string, quantity: number, amount: number, currency: string, status: string }} OrderView
 * @typedef {{ products: Product[], copy: Record<string, string>, pay: Record<string, string>, provider: string,
 *   vars: Record<string, string> }} Shop
 * @typedef {{ orders: OrderView[], message?: { kind: 'ok' | 'error' | 'back', text: string } | null,
 *   poll?: { since: number } | null }} ShopStatus
 */

/** @param {Shop} shop @param {ShopStatus} status */
export function shopStatus(shop, { orders, message = null, poll = null }) {
  const f = (/** @type {string | undefined} */ s) => fill(s, shop.vars);
  return html`<div data-shop-status id="shop-status" aria-live="polite"${attrs(poll
    ? { 'hx-get': `/shop/orders?checkout=order&since=${poll.since}`, 'hx-trigger': 'every 4s', 'hx-swap': 'outerHTML' } : {})}>
  ${message?.kind === 'ok' && html`<div class="alert" role="status">${message.text}</div>`}
  ${message?.kind === 'error' && html`<div class="alert error" role="alert">${message.text}</div>`}
  ${message?.kind === 'back' && html`<p class="muted" style="margin: 0 0 10px">${message.text}</p>`}
  ${orders.length > 0 && html`<div class="list order-list">
    <strong>${f(shop.copy.orders || 'Orders')}</strong>
    ${orders.map((o) => html`<div class="order-row">
      <span class="who"><span>${o.productName} × ${o.quantity}</span><span class="muted">${formatMoney(o.amount, o.currency)}</span></span>
      <span class="${o.status === 'paid' ? 'badge live' : 'badge wait'}">${o.status === 'paid' ? shop.pay.paid : shop.pay.unpaid}</span>
    </div>`)}
  </div>`}
</div>`;
}

/** @param {Shop} shop @param {{ compact: boolean, status?: ShopStatus }} o */
export function shopPanel(shop, { compact, status = { orders: [] } }) {
  const c = shop.copy;
  const f = (/** @type {string | undefined} */ s) => fill(s, shop.vars);
  return html`<section class="${compact ? 'shop-panel card' : 'section shop-section'}" id="shop" aria-labelledby="shop-title" data-shop>
  <div class="${compact ? '' : 'wrap'}">
    <div class="shop-head">
      <h2 id="shop-title">${f(c.title || 'Shop')}</h2>
      ${shop.provider === 'test' && html`<p class="pay-note">${raw(icon('info', 16))}<span>${shop.pay.test || 'Test payment: no money is taken.'}</span></p>`}
    </div>
    <div class="shop">
      <form class="card shop-buyer" id="shop-buyer" data-shop-buyer novalidate aria-label="Your details">
        <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
        <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
        ${shopStatus(shop, status)}
      </form>
      <div class="products">
        ${shop.products.map((p, i) => html`<article class="card product" data-product="${p.id}">
          <div class="product-top">
            <span class="product-tile">${p.imageUrl !== '' ? html`<img src="${p.imageUrl}" alt="">` : raw(icon('gift', 22))}</span>
            <div class="product-body">
              <h3>${p.name}</h3>
              ${p.description !== '' && html`<p class="muted">${p.description}</p>`}
            </div>
          </div>
          <div class="product-buy">
            <strong class="price">${formatMoney(p.price, p.currency)}</strong>
            <select class="input qty" id="qty-${i + 1}" name="quantity" data-qty title="${f(c.quantity || 'Quantity')}" aria-label="${f(c.quantity || 'Quantity')}: ${p.name}">
              ${Array.from({ length: 10 }, (_, i) => html`<option value="${i + 1}">${i + 1}</option>`)}
            </select>
            <button class="btn" type="button" data-buy="${p.id}"${attrs({
              'hx-post': '/shop/orders', 'hx-include': `#shop-buyer, #qty-${i + 1}`, 'hx-vals': { productId: p.id },
              'hx-target': '#shop-status', 'hx-swap': 'outerHTML', 'hx-disabled-elt': 'this',
            })}>${f(c.buy || 'Buy')}</button>
          </div>
        </article>`)}
      </div>
    </div>
  </div>
</section>`;
}
