// Meet Hour starter kit: browser helpers shared by the pages (kit API calls, texts, times and amounts, a small DOM
// builder, the light / dark switch, the payment step of paid bookings, and the embedded Meet Hour meeting). No build
// step: plain JavaScript.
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

  /** An amount in minor units (cents) as the browser writes money: 2500 USD → "$25.00", 500 JPY → "¥500". */
  function money(amount, currency) {
    try {
      const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
      return format.format(Number(amount) / 10 ** format.resolvedOptions().maximumFractionDigits);
    } catch (e) {
      return `${(Number(amount) / 100).toFixed(2)} ${currency || ''}`.trim();
    }
  }

  /** A feather icon the server rendered for the page (page data "icons"); trusted markup, never user input. */
  function icon(markup, className) {
    const span = h('span', { class: className || null, 'aria-hidden': 'true' });
    if (markup) span.innerHTML = markup;
    return span;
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

  /** The page's data (texts, flow, time zone ...), written by the Blade view. */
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
    const title = demo ? 'Demo meetings are not available right now'
      : code === 'too_early' ? 'It is a little early'
        : code === 'plan_required' ? 'A Meet Hour plan is needed' : 'The meeting could not open';
    return h('div', { class: 'card', role: 'alert', style: { maxWidth: '680px' } },
      h('h1', { style: { fontSize: '26px' } }, title),
      h('p', { class: 'muted' }, message),
      code === 'plan_required' ? h('p', { class: 'muted' }, 'The account in ', h('code', null, '.env'), ' needs that plan for this kind of meeting (Meet Hour dashboard › Plans). Demo mode works without it.') : null,
      demo ? h('p', { class: 'muted' }, 'Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in ', h('code', null, '.env'),
        ' (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.') : null,
      h('a', { class: 'btn ghost', href: '/' }, 'Back to home'));
  }

  // ---- Payment step (paid bookings) ---------------------------------------------------------------------------

  /**
   * The payment step of an unpaid booking: what it costs, "Pay {amount}", the test-payment notice (no Stripe key:
   * nothing is charged and the booking is paid at once), and errors. With Stripe the page moves to Stripe Checkout;
   * Stripe sends the guest back to returnPath (?checkout=1), where the page asks for the booking again.
   * opts: { id, token, booking, copy (copy.pay), payments, icon, returnPath, onPaid(booking) }
   */
  function payStep(opts) {
    const { id, token, booking, copy, payments } = opts;
    const amount = money(booking.amount, booking.currency);
    const message = h('div', { 'aria-live': 'polite' });
    const button = h('button', { class: 'btn', type: 'button', 'data-pay': '' }, fill(copy.button, { amount }));
    button.addEventListener('click', async () => {
      button.disabled = true;
      message.replaceChildren();
      try {
        const r = await api(`/api/kit/bookings/${id}/pay`, { method: 'POST', headers: { 'X-Booking-Token': token }, body: JSON.stringify({ returnUrl: location.origin + opts.returnPath }) });
        if (r.checkoutUrl) {
          message.replaceChildren(h('p', { class: 'muted', style: { margin: '0' } }, copy.redirect));
          location.href = r.checkoutUrl;
          return;
        }
        opts.onPaid(r.booking);
      } catch (e) {
        button.disabled = false;
        message.replaceChildren(h('div', { class: 'alert error', role: 'alert', style: { margin: '0' } }, e.message));
      }
    });
    return h('section', { class: 'pay-step', 'aria-label': copy.title, 'data-pay-step': '' },
      h('div', { class: 'pay-head' },
        icon(opts.icon, 'pay-tile'),
        h('div', { class: 'pay-what' }, h('strong', null, copy.title), h('span', { class: 'muted' }, [payments && payments.label, amount].filter(Boolean).join(' · '))),
        h('span', { class: 'badge wait' }, copy.unpaid)),
      h('p', { class: 'muted', style: { margin: '0' } }, copy.required),
      h('div', null, button),
      payments && payments.provider === 'test' ? h('p', { class: 'pay-note' }, copy.test) : null,
      param('checkout') ? h('p', { class: 'muted', style: { margin: '0', fontSize: '14px' } }, copy.back) : null,
      message);
  }

  /** "Paid · $25.00" for a paid booking (waiting room, meeting page). */
  function paidLine(booking, copy) {
    return h('span', { class: 'badge live' }, `${copy.paid} · ${money(booking.amount, booking.currency)}`);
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

  window.Kit = { api, rememberBooking, bookingToken, fill, formatTime, money, icon, h, data, param, joinProblem, payStep, paidLine, meeting, closeMeeting };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initThemeToggle); else initThemeToggle();
})();
