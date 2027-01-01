// Host dashboard (/host): sign in with the host code, see who is waiting and admit them, start a session as host
// (moderator), add sessions (classes, webinars), Meeting settings, and webhooks, contacts and recordings from Meet Hour.
// Use case features: paid / unpaid bookings, the Orders tab (use cases that sell), Observe silently (quality review)
// and the plan badge (use cases that need the Meet Hour Webinar plan in live mode).
// ?tab=settings|orders|webhooks|contacts|recordings opens a tab directly.
//
// Signing in (POST /api/kit/host/login) sets an httpOnly cookie: the browser never holds the host code or a host token,
// it only sends that cookie with each kit API call. The dashboard asks for the overview again every 5 seconds.
import { api, config, every, fill, formatTime, go, html, money, on, param, show, stopTimers, vars } from '../kit.js';
import { frame } from '../layout.js';
import { settingsPanel } from '../host-settings.js';

export async function start() {
  const kit = await config();
  frame(kit);
  const u = kit.useCase;
  const v = vars(kit);
  const f = (/** @type {string} */ s, extra = {}) => fill(s, { ...v, ...extra });
  // What this use case's dashboard shows.
  const p = {
    title: f(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, timezone: kit.timezone || 'UTC',
    hint: kit.hostCodeHint, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session,
    plan: u.plan || 'developer', planBadge: u.plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
    paidBookings: kit.payments?.mode === 'booking', pay: u.copy.pay ?? null, payProvider: kit.payments?.provider ?? null,
    shop: kit.payments?.mode === 'products' ? u.copy.shop ?? {} : null,
    observer: u.observer ? u.copy.observer ?? null : null,
    scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
  };
  const root = /** @type {Element} */ (document.getElementById('host'));

  /** @type {Record<string, string>} */
  const TAB_NAMES = { today: '', settings: 'Meeting settings', ...(p.shop ? { orders: f(p.shop.orders || 'Orders') } : {}), webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };
  const initial = param('tab');
  let tab = initial && Object.hasOwn(TAB_NAMES, initial) ? initial : 'today';
  /** @type {any} */
  let data = null; // the overview: { waiting, upcoming, events, orders, mode }
  let error = '';
  let note = '';
  let polling = false;
  /** @type {{ alerts: Element, tabs: Element, panelHost: Element, update: (() => void) | null } | null} */
  let dash = null;

  // ---- Data ------------------------------------------------------------------------------------------------------

  async function load() {
    try {
      data = await api('/api/kit/host/overview');
      if (!dash) renderDashboard(); else dash.update?.();
      if (!polling) { polling = true; every(5000, load); }
    } catch (e) {
      const err = /** @type {Error & { status?: number }} */ (e);
      if (err.status === 401) {
        dash = null;
        if (polling) { polling = false; stopTimers(); }
        renderLogin();
      } else {
        error = err.message;
        if (dash) renderAlerts(); else show(root, html`<div class="alert error" role="alert">${error}</div>`);
      }
    }
  }

  /** Do something (admit, add a session ...), then show the overview again; errors show above the tabs. */
  async function act(/** @type {() => Promise<unknown>} */ fn) {
    error = '';
    renderAlerts();
    try {
      await fn();
      await load();
    } catch (e) {
      error = /** @type {Error} */ (e).message;
      renderAlerts();
    }
  }

  // ---- Sign in ---------------------------------------------------------------------------------------------------

  function renderLogin() {
    show(root, html`<form class="card" style="max-width: 440px" data-login>
      <h1 style="font-size: 28px">${p.title}</h1>
      <p class="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).${p.hint ? html` In demo mode it is <code>${p.hint}</code>.` : null}</p>
      <div data-login-error></div>
      <div class="field"><label for="code">Host code</label><input class="input" id="code" name="code" type="password" autocomplete="current-password" value="${p.hint || ''}" required></div>
      <button class="btn" type="submit">Sign in</button>
    </form>`);
  }

  on(root, 'submit', '[data-login]', async (form, event) => {
    event.preventDefault();
    const box = /** @type {Element} */ (form.querySelector('[data-login-error]'));
    show(box, '');
    try {
      await api('/api/kit/host/login', { method: 'POST', body: JSON.stringify({ code: new FormData(form).get('code') }) });
      error = '';
      note = '';
      await load();
    } catch (e) {
      show(box, html`<div class="alert error" role="alert">${/** @type {Error} */ (e).message}</div>`);
    }
  });

  // ---- Dashboard frame -------------------------------------------------------------------------------------------

  function renderDashboard() {
    show(root, html`<div class="page-head">
        <div>
          <h1>${p.title}</h1>
          <p class="muted" style="margin: 6px 0 0">${data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'}</p>
          ${p.planBadge ? html`<p style="margin: 8px 0 0"><span class="badge plan" data-plan="${p.plan}">${p.planBadge}</span></p>` : null}
        </div>
        <button class="btn ghost small" type="button" data-signout>Sign out</button>
      </div>
      <div data-alerts></div>
      <div class="tabs" role="tablist">${Object.keys(TAB_NAMES).map((t) => html`<button type="button" role="tab" aria-selected="${tab === t}" data-tab="${t}">${t === 'today' ? f(p.copy.upcoming) : TAB_NAMES[t]}</button>`)}</div>
      <div data-panel></div>`);
    dash = { alerts: /** @type {Element} */ (root.querySelector('[data-alerts]')), tabs: /** @type {Element} */ (root.querySelector('.tabs')), panelHost: /** @type {Element} */ (root.querySelector('[data-panel]')), update: null };
    renderAlerts();
    renderPanel();
  }

  function renderAlerts() {
    if (!dash) return;
    show(dash.alerts, html`${error ? html`<div class="alert error" role="alert">${error}</div>` : null}${note ? html`<div class="alert" role="status">${note}</div>` : null}`);
  }

  on(root, 'click', '[data-signout]', () => act(async () => {
    await api('/api/kit/host/logout', { method: 'POST' });
  }));

  on(root, 'click', '[data-tab]', (button) => {
    if (!dash) return;
    tab = button.dataset.tab;
    for (const b of dash.tabs.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(/** @type {HTMLElement} */ (b).dataset.tab === tab));
    const url = new URL(location.href);
    if (tab === 'today') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    history.replaceState(null, '', url);
    renderPanel();
  });

  /** Each tab draws into a new element of its own (its listeners go with it) and may return an update function. */
  function renderPanel() {
    if (!dash) return;
    const el = document.createElement('div');
    dash.panelHost.replaceChildren(el);
    const panels = /** @type {Record<string, (el: Element) => (() => void) | void>} */ ({
      today: todayPanel, settings: (x) => settingsPanel(x, kit), orders: ordersPanel, webhooks: webhooksPanel,
      contacts: (x) => listPanel(x, 'contacts'), recordings: (x) => listPanel(x, 'recordings'),
    });
    dash.update = panels[tab](el) || null;
  }

  // ---- Today: waiting, upcoming, new session -----------------------------------------------------------------------

  /** "Paid" / "Not paid yet" for one booking, "Paid 2" / "Not paid yet 1" for a session's bookings (paid use cases). */
  function paymentBadges(/** @type {any[]} */ bookings) {
    if (!p.paidBookings || !p.pay || !bookings.length) return null;
    const paid = bookings.filter((b) => b.paymentStatus === 'paid').length;
    const unpaid = bookings.filter((b) => b.paymentStatus === 'unpaid').length;
    const n = (/** @type {number} */ count) => (bookings.length > 1 ? ` ${count}` : '');
    return html`${paid ? html`<span class="badge live">${p.pay.paid}${n(paid)}</span>` : null}${unpaid ? html`<span class="badge wait">${p.pay.unpaid}${n(unpaid)}</span>` : null}`;
  }

  const observeButton = (/** @type {string} */ sessionId) => (p.observer ? html`<button class="btn ghost small" type="button" data-observe="${sessionId}">${p.observer.button}</button>` : null);

  function todayPanel(/** @type {Element} */ el) {
    const canAdd = p.flow === 'group' || p.flow === 'webinar';
    show(el, html`<div class="layout-2">
      <div class="list" data-lists></div>
      ${canAdd ? html`<form class="card" aria-labelledby="add-title" data-add-session>
          <h2 id="add-title" style="font-size: 20px">New ${v.noun}</h2>
          <div class="field"><label for="title">Title</label><input class="input" id="title" name="title" required maxlength="120"></div>
          <div class="field"><label for="startsAt">Starts</label><input class="input" id="startsAt" name="startsAt" type="datetime-local" required></div>
          <div class="field"><label for="durationMin">Length (minutes)</label><input class="input" id="durationMin" name="durationMin" type="number" min="5" max="480" value="${p.session.durationMin}"></div>
          <div class="field"><label for="capacity">Seats</label><input class="input" id="capacity" name="capacity" type="number" min="1" value="${p.session.capacity}"></div>
          <button class="btn" type="submit">Add ${v.noun}</button>
        </form>`
        : html`<aside class="card">
          <h2 style="font-size: 20px">Share your booking page</h2>
          <p class="muted">${p.guestLabel}s book on <a href="/book">/book</a>. You see them here as soon as they book${p.admit ? ' or check in' : ''}.</p>
        </aside>`}
    </div>`);
    const lists = /** @type {Element} */ (el.querySelector('[data-lists]'));

    on(el, 'click', '[data-admit]', (b) => act(() => api(`/api/kit/host/bookings/${encodeURIComponent(b.dataset.admit)}/admit`, { method: 'POST' })));
    on(el, 'click', '[data-start]', (b) => go(`/host/session/${b.dataset.start}`));
    on(el, 'click', '[data-observe]', (b) => go(`/host/session/${b.dataset.observe}/observe`));
    on(el, 'submit', '[data-add-session]', async (form, event) => {
      event.preventDefault();
      const values = new FormData(form);
      const local = String(values.get('startsAt') || '');
      await act(() => api('/api/kit/host/sessions', { method: 'POST', body: JSON.stringify({
        title: values.get('title'), startsAt: local ? new Date(local).toISOString() : '', durationMin: Number(values.get('durationMin')), capacity: Number(values.get('capacity')),
      }) }));
      form.reset();
    });

    let shown = '';
    const update = () => {
      const key = JSON.stringify([data.waiting, data.upcoming]);
      if (key === shown) return; // unchanged: keep the buttons (and the keyboard focus)
      shown = key;
      show(lists, html`
        ${p.admit || data.waiting.length ? html`<section class="card" aria-labelledby="waiting-title">
          <h2 id="waiting-title" style="font-size: 20px">${f(p.copy.waiting)} <span class="badge wait">${data.waiting.length}</span></h2>
          ${data.waiting.length === 0 ? html`<p class="muted">Nobody is waiting.</p>` : html`<div class="list">${data.waiting.map((/** @type {any} */ { booking, session }) => html`<div class="row">
            <span class="who"><strong>${booking.name}</strong><span class="muted">${session.title} · ${formatTime(session.startsAt, p.timezone)}</span></span>
            <span style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
              ${paymentBadges([booking])}
              <button class="btn small" type="button" data-admit="${booking.id}">${f(p.copy.admit)}</button>
              <button class="btn ghost small" type="button" data-start="${session.id}">${f(p.copy.join)}</button>
              ${observeButton(session.id)}
            </span>
          </div>`)}</div>`}
        </section>` : null}
        <section class="card" aria-labelledby="upcoming-title">
          <h2 id="upcoming-title" style="font-size: 20px">${f(p.copy.upcoming)}</h2>
          ${p.observer ? html`<p class="muted" style="margin-top: -4px; font-size: 14px">${p.observer.button}: ${p.observer.hint}</p>` : null}
          ${data.upcoming.length === 0 ? html`<p class="muted">${f(p.copy.empty)}</p>` : html`<div class="list">${data.upcoming.map((/** @type {any} */ { session, bookings }) => html`<div class="row">
            <span class="who"><strong>${session.title}</strong><span class="muted">${formatTime(session.startsAt, p.timezone)} · ${session.durationMin} min · ${bookings.length ? bookings.map((/** @type {any} */ b) => b.name).join(', ') : `No ${p.guestLabel.toLowerCase()}s yet`}</span></span>
            <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
              ${session.status === 'live' ? html`<span class="badge live">Live</span>` : null}
              ${data.mode === 'live' && session.hasMeeting ? html`<span class="badge">${f(p.scheduledLabel)}</span>` : null}
              ${paymentBadges(bookings)}
              <button class="btn small" type="button" data-start="${session.id}">${f(p.copy.join)}</button>
              ${observeButton(session.id)}
            </span>
          </div>`)}</div>`}
        </section>`);
    };
    update();
    return update;
  }

  // ---- Orders (use cases that sell or take gifts) ----------------------------------------------------------------

  function ordersPanel(/** @type {Element} */ el) {
    const shop = p.shop || {};
    show(el, html`<section class="card">
      <h2 style="font-size: 20px">${f(shop.orders || 'Orders')}</h2>
      <p class="muted">The latest 20. Buyers pay on the home and meeting pages${p.payProvider === 'stripe' ? ' with Stripe Checkout.' : html`: test payments, nothing is charged (set <code>STRIPE_SECRET_KEY</code> for real ones).`}</p>
      <div data-orders></div>
    </section>`);
    const list = /** @type {Element} */ (el.querySelector('[data-orders]'));
    let shown = '';
    const update = () => {
      const key = JSON.stringify(data.orders);
      if (key === shown) return;
      shown = key;
      const orders = data.orders || [];
      show(list, orders.length === 0 ? html`<p class="muted">${f(shop.empty || 'No orders yet.')}</p>` : html`<div class="list">${orders.map((/** @type {any} */ o) => html`<div class="row">
        <span class="who"><strong>${o.buyerName}</strong><span class="muted">${o.productName} × ${o.quantity} · ${o.buyerEmail}</span></span>
        <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
          <strong>${money(o.amount, o.currency)}</strong>
          <span class="${o.status === 'paid' ? 'badge live' : 'badge wait'}">${o.status === 'paid' ? (p.pay ? p.pay.paid : 'Paid') : (p.pay ? p.pay.unpaid : 'Not paid yet')}</span>
          <span class="muted" style="font-size: 14px">${formatTime(o.createdAt, p.timezone)}</span>
        </span>
      </div>`)}</div>`);
    };
    update();
    return update;
  }

  // ---- Webhooks ----------------------------------------------------------------------------------------------------

  function webhooksPanel(/** @type {Element} */ el) {
    show(el, html`<section class="card">
      <div class="cta-row"><h2 style="font-size: 20px; margin: 0">Webhook events</h2><button class="btn small" type="button" data-webhook-test>Send a test webhook</button></div>
      <p class="muted" style="margin-top: 10px">Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event's signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
      <div data-events></div>
    </section>`);
    const list = /** @type {Element} */ (el.querySelector('[data-events]'));
    on(el, 'click', '[data-webhook-test]', () => act(async () => {
      await api('/api/kit/host/webhook-test', { method: 'POST' });
      note = 'Test webhook received and its signature checked.';
      renderAlerts();
    }));
    let shown = '';
    const update = () => {
      const key = JSON.stringify(data.events);
      if (key === shown) return;
      shown = key;
      show(list, data.events.length === 0 ? html`<p class="muted">No events yet.</p>` : html`<div class="list">${data.events.map((/** @type {any} */ ev) => html`<div class="row">
        <span class="who"><strong class="mono">${ev.type}</strong><span class="muted">${ev.meetingId || '—'}</span></span>
        <span class="muted">${formatTime(ev.receivedAt, p.timezone)}</span>
      </div>`)}</div>`);
    };
    update();
    return update;
  }

  // ---- Contacts and recordings (from Meet Hour in live mode) ----------------------------------------------------------

  function listPanel(/** @type {Element} */ el, /** @type {'contacts' | 'recordings'} */ which) {
    show(el, html`<section class="card"><h2 style="font-size: 20px">${which === 'contacts' ? 'Contacts' : 'Recordings'}</h2><div data-list><p class="muted">Loading…</p></div></section>`);
    const body = /** @type {Element} */ (el.querySelector('[data-list]'));
    api(`/api/kit/host/${which}`).then((r) => {
      const list = r[which] || [];
      show(body, list.length === 0
        ? html`<p class="muted">${which === 'recordings'
          ? (kit.mode === 'live' ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).')
          : 'No contacts yet.'}</p>`
        : html`<div class="list">${list.map((/** @type {any} */ item) => html`<div class="row">
          <span class="who"><strong>${item.name}</strong><span class="muted">${item.email != null ? item.email : (item.date != null ? item.date : '')}</span></span>
          ${item.duration ? html`<span class="muted">${item.duration}</span>` : null}
        </div>`)}</div>`);
    }).catch((e) => { error = e.message; renderAlerts(); });
  }

  await load();
}
