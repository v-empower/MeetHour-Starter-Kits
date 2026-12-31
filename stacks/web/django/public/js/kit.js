// Meet Hour starter kit: browser helpers shared by the pages (kit API calls, texts and times, a small DOM builder,
// the light / dark switch, and the embedded Meet Hour meeting). No build step: plain JavaScript.
(function () {
  'use strict';

  /** Call the kit API; a failed answer throws an Error with code (the API's "error"), status and body. */
  async function api(path, init = {}) {
    const res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers || {}) },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.message || `Request failed (${res.status})`), { code: json.error, status: res.status, body: json });
    return json;
  }

  function rememberBooking(id, token) {
    try { localStorage.setItem(`kit-booking-${id}`, token); } catch (e) { /* private mode */ }
  }

  /** The guest's private booking token: from the link (?t=), else the one this device kept. */
  function bookingToken(id, fromUrl) {
    if (fromUrl) { rememberBooking(id, fromUrl); return fromUrl; }
    try { return localStorage.getItem(`kit-booking-${id}`) || ''; } catch (e) { return ''; }
  }

  /** Fill {noun}, {host}, {time} ... in a kit text and start it with a capital letter. */
  function fill(text, vars) {
    const out = String(text == null ? '' : text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  function formatTime(isoTime, timeZone, locale = 'en-GB') {
    return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
  }

  /** h('button', { class: 'btn', onclick }, 'Text', child, [more]): build an element. */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (key.startsWith('aria-') && value != null) { el.setAttribute(key, String(value)); continue; }
      if (value == null || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === 'style' && typeof value === 'object') {
        for (const [prop, v] of Object.entries(value)) {
          if (prop.startsWith('--')) el.style.setProperty(prop, v); else el.style[prop] = v;
        }
      } else if (key === 'checked' || key === 'selected') el[key] = Boolean(value);
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    append(el, children);
    return el;
  }

  function append(el, children) {
    for (const child of children) {
      if (child == null || child === false) continue;
      if (Array.isArray(child)) append(el, child);
      else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
  }

  /** The page's data (texts, flow, time zone ...), written by the page template. */
  function data() {
    const el = document.getElementById('kit-data');
    return el ? JSON.parse(el.textContent) : {};
  }

  function param(name) {
    return new URLSearchParams(location.search).get(name);
  }

  /** Why the meeting could not open, and what to do about it. */
  function joinProblem(code, message) {
    const demo = code === 'demo_unavailable';
    return h('div', { class: 'card', role: 'alert', style: { maxWidth: '680px' } },
      h('h1', { style: { fontSize: '26px' } }, demo ? 'Demo meetings are not available right now' : code === 'too_early' ? 'It is a little early' : 'The meeting could not open'),
      h('p', { class: 'muted' }, message),
      demo ? h('p', { class: 'muted' }, 'Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in ', h('code', null, '.env'),
        ' (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.') : null,
      h('a', { class: 'btn ghost', href: '/' }, 'Back to home'));
  }

  // ---- The embedded meeting (Meet Hour external API) ----------------------------------------------------------

  let scriptPromise = null;

  /** Load {scriptUrl}?apiKey=... once; resolves with window.MeetHourExternalAPI. */
  function loadExternalApi(join) {
    if (window.MeetHourExternalAPI) return Promise.resolve(window.MeetHourExternalAPI);
    if (!scriptPromise) {
      scriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.async = true;
        script.src = `${join.scriptUrl}${join.scriptUrl.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(join.apiKey || '')}`;
        script.onload = () => (window.MeetHourExternalAPI ? resolve(window.MeetHourExternalAPI) : reject(new Error('The Meet Hour meeting script did not start.')));
        script.onerror = () => { scriptPromise = null; reject(new Error(`The Meet Hour meeting script could not be loaded (${join.scriptUrl}).`)); };
        document.head.appendChild(script);
      });
    }
    return scriptPromise;
  }

  /**
   * The meeting element. The join token already carries the kit's Conference UI / Config Settings; the same values
   * here cover the embed. readyToClose (the meeting ended or the person left) calls onLeave.
   */
  function meeting(join, onLeave, onProblem) {
    const parentNode = h('div');
    const node = h('div', { class: 'meeting', 'data-testid': 'meeting' }, parentNode);
    loadExternalApi(join).then((MeetHourExternalAPI) => {
      const conference = join.conference || {};
      const api = new MeetHourExternalAPI(join.domain, {
        roomName: join.meetingId,
        jwt: join.jwt,
        pcode: join.passcode,
        apiKey: join.apiKey,
        parentNode,
        userInfo: { displayName: join.displayName },
        configOverwrite: { disableInviteFunctions: true, ...(conference.config || {}), toolbarButtons: conference.toolbar },
        interfaceConfigOverwrite: { DISABLE_TOURS: true, TOOLBAR_BUTTONS: conference.toolbar },
      });
      node.meetHour = api;
      parentNode.style.height = '100%';
      parentNode.style.width = '100%';
      // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
      const frame = parentNode.querySelector('iframe');
      if (frame) frame.style.display = 'block';
      api.on('readyToClose', () => onLeave());
    }).catch((e) => { if (onProblem) onProblem(e); });
    return node;
  }

  /** Close the meeting in a container (when the page moves on). */
  function closeMeeting(root) {
    const node = root && root.querySelector('.meeting');
    try { if (node && node.meetHour && node.meetHour.dispose) node.meetHour.dispose(); } catch (e) { /* already closed */ }
  }

  // ---- Payments (contract 1.1): the payment step of a paid booking, and the shop (products, gifts) ------------

  /** An amount in minor units (cents) as money: 2500 USD → "$25.00". */
  function formatMoney(amount, currency, locale = 'en-US') {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'USD' }).format((amount || 0) / 100);
    } catch (e) {
      return `${((amount || 0) / 100).toFixed(2)} ${currency}`;
    }
  }

  /**
   * The payment step of a paid booking: test payments mark it paid at once; with Stripe the guest goes to Stripe
   * Checkout and comes back to the waiting room, which shows it paid.
   */
  function payment({ bookingId, token, amount, currency, provider, copy, onPaid }) {
    const money = formatMoney(amount, currency);
    const button = h('button', { class: 'btn', type: 'button' }, fill(copy.button, { amount: money }));
    const node = h('div', { class: 'pay', 'aria-live': 'polite' },
      h('div', { class: 'pay-amount' }, h('span', { class: 'muted' }, fill(copy.title, {})), h('strong', null, money)),
      h('p', { class: 'muted', style: { margin: '0 0 14px' } }, fill(copy.required, {})),
      button,
      provider === 'test' ? h('p', { class: 'pay-test' }, fill(copy.test, {})) : null);
    button.addEventListener('click', async () => {
      button.disabled = true;
      if (provider === 'stripe') button.textContent = fill(copy.redirect, {});
      const old = node.querySelector('.alert');
      if (old) old.remove();
      try {
        const r = await api(`/api/kit/bookings/${bookingId}/pay`, {
          method: 'POST', headers: { 'X-Booking-Token': token }, body: JSON.stringify({ returnUrl: location.href }),
        });
        if (r.checkoutUrl) location.assign(r.checkoutUrl); else onPaid();
      } catch (e) {
        node.append(h('div', { class: 'alert error', role: 'alert', style: { marginTop: '12px' } }, e.message));
        button.disabled = false;
        button.textContent = fill(copy.button, { amount: money });
      }
    });
    return node;
  }

  const ORDERS = 'kit-orders';
  function savedOrders() {
    try { return JSON.parse(localStorage.getItem(ORDERS) || '[]'); } catch (e) { return []; }
  }

  /**
   * Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay (Stripe
   * Checkout or test payments). Orders are remembered on this device with their private token so their status shows.
   */
  function shop({ copy, pay, provider, compact = false, prefill = {}, iconSvg = '' }) {
    const f = (s, v = {}) => fill(s, v);
    const node = h('section', { class: compact ? 'shop compact' : 'shop', 'aria-labelledby': 'shop-title' });
    let products = null;
    let picked = null;
    let orders = [];
    let error = '';
    let busy = false;

    async function refreshOrders() {
      const list = await Promise.all(savedOrders().slice(-5).map((o) => api(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } })
        .then((r) => r.order).catch(() => null)));
      orders = list.filter(Boolean).reverse();
      render();
    }

    async function buy(e) {
      e.preventDefault();
      if (!picked || busy) return;
      const form = new FormData(e.currentTarget);
      busy = true;
      error = '';
      render();
      try {
        const r = await api('/api/kit/orders', {
          method: 'POST',
          body: JSON.stringify({ productId: picked.id, quantity: Number(form.get('quantity') || 1), name: form.get('name'), email: form.get('email'), returnUrl: location.href }),
        });
        try { localStorage.setItem(ORDERS, JSON.stringify([...savedOrders(), { id: r.order.id, token: r.orderToken }].slice(-20))); } catch (err) { /* private mode */ }
        if (r.checkoutUrl) { location.assign(r.checkoutUrl); return; }
        picked = null;
        busy = false;
        await refreshOrders();
        return;
      } catch (err) {
        error = err.message;
      }
      busy = false;
      render();
    }

    function render() {
      if (!products) { node.replaceChildren(error ? h('div', { class: 'alert error', role: 'alert' }, error) : ''); return; }
      const money = (p) => formatMoney(p.price, p.currency);
      node.replaceChildren(...[
        h('h2', { id: 'shop-title', style: compact ? { fontSize: '20px' } : null }, f(copy.title)),
        provider === 'test' ? h('p', { class: 'pay-test', style: { marginTop: '0' } }, f(pay.test)) : null,
        h('div', { class: 'products' }, products.map((p) => {
          const ico = h('span', { class: 'ico', 'aria-hidden': 'true' });
          // The use case's Feather icon (from the server) when the product has no photo.
          if (p.imageUrl) ico.append(h('img', { src: p.imageUrl, alt: '' })); else ico.innerHTML = iconSvg;
          return h('article', { class: picked && picked.id === p.id ? 'product card picked' : 'product card' },
            ico,
            h('h3', null, p.name),
            p.description ? h('p', { class: 'muted' }, p.description) : null,
            h('div', { class: 'product-foot' },
              h('strong', null, money(p)),
              h('button', { class: 'btn small', type: 'button', 'aria-pressed': Boolean(picked && picked.id === p.id), onclick: () => { picked = p; render(); } }, f(copy.buy))));
        })),
        picked ? h('form', { class: 'card order-form', onsubmit: buy },
          h('h3', null, `${picked.name} · ${money(picked)}`),
          h('div', { class: 'order-fields' },
            h('div', { class: 'field' }, h('label', { for: 'o-name' }, 'Your name'), h('input', { class: 'input', id: 'o-name', name: 'name', required: true, maxlength: '60', value: prefill.name || null, autocomplete: 'name' })),
            h('div', { class: 'field' }, h('label', { for: 'o-email' }, 'E-mail'), h('input', { class: 'input', id: 'o-email', name: 'email', type: 'email', required: true, value: prefill.email || null, autocomplete: 'email' })),
            h('div', { class: 'field' }, h('label', { for: 'o-qty' }, f(copy.quantity)), h('input', { class: 'input', id: 'o-qty', name: 'quantity', type: 'number', min: '1', max: '10', value: '1' }))),
          h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
            h('button', { class: 'btn', type: 'submit', disabled: busy }, busy && provider === 'stripe' ? f(pay.redirect) : f(pay.button, { amount: money(picked) })),
            h('button', { class: 'btn ghost', type: 'button', onclick: () => { picked = null; render(); } }, 'Cancel'))) : null,
        error ? h('div', { class: 'alert error', role: 'alert' }, error) : null,
        orders.length ? h('div', { class: 'list', style: { marginTop: '16px' }, 'aria-live': 'polite' },
          orders.map((o) => h('div', { class: 'row' },
            h('span', { class: 'who' }, h('strong', null, `${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`), h('span', { class: 'muted' }, formatMoney(o.amount, o.currency))),
            h('span', { class: o.status === 'paid' ? 'badge live' : 'badge wait' }, o.status === 'paid' ? f(pay.paid) : f(pay.unpaid)))),
          orders.some((o) => o.status === 'paid') ? h('p', { class: 'muted', style: { margin: '0' } }, f(copy.ordered)) : null) : null,
      ].filter(Boolean));
    }

    api('/api/kit/products').then((r) => { products = r.products; render(); }).catch((e) => { error = e.message; render(); });
    refreshOrders();
    return node;
  }

  // ---- Light / dark switch: the choice is kept on this device; with none, the system setting decides. ---------

  function initThemeToggle() {
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      let scheme = null;
      try { scheme = localStorage.getItem('kit-scheme'); } catch (e) { /* private mode */ }
      if (scheme !== 'light' && scheme !== 'dark') scheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      const paint = () => {
        const label = scheme === 'dark' ? 'Use light mode' : 'Use dark mode';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.firstElementChild.textContent = scheme === 'dark' ? '☀' : '☾';
      };
      paint();
      button.addEventListener('click', () => {
        scheme = scheme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('kit-scheme', scheme); } catch (e) { /* private mode */ }
        document.documentElement.dataset.scheme = scheme;
        paint();
      });
    }
  }

  window.Kit = { api, rememberBooking, bookingToken, fill, formatTime, formatMoney, h, data, param, joinProblem, meeting, closeMeeting, payment, shop };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initThemeToggle); else initThemeToggle();
})();
