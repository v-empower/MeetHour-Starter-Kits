// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// add sessions (classes, webinars), Meeting settings, and webhooks, contacts and recordings from Meet Hour. Use case
// features: paid / unpaid bookings, the Orders tab (use cases that sell), Observe silently (quality review) and the plan
// badge (use cases that need the Meet Hour Webinar plan in live mode). /host?tab=settings|orders|webhooks|contacts|
// recordings opens a tab directly; the tabs swap #host-body (GET /host/tab/<tab>). The lists ask again every 5 seconds
// and get 204 while nothing changed.
import { createHash } from 'node:crypto';
import { catalog, env, fill, mode, theme, useCase, vars } from '../lib/kit.js';
import { paidBookings, payments, products } from '../lib/service.js';
import { formatMoney } from '../lib/money.js';
import { attrs, html } from './html.js';
import { layout } from './layout.js';
import { alerts, formatTime } from './parts.js';

/** @typedef {import('./html.js').Html} Html */
/** @typedef {ReturnType<typeof import('../lib/service.js').overview>} Overview */
/** @typedef {ReturnType<typeof import('../lib/conference.js').settings>} Settings */

const f = (/** @type {string | undefined} */ s, extra = {}) => fill(s, { ...vars(), ...extra });

/** A hash of a fragment's markup: polls send it back (v) and get 204 while it is the same. */
const versionOf = (/** @type {Html} */ markup) => createHash('sha256').update(markup.value).digest('hex').slice(0, 16);

/** A list that asks for itself again every 5 seconds. */
function polled(/** @type {string} */ id, /** @type {string} */ url, /** @type {Html} */ body, /** @type {string | null} */ className = null) {
  const v = versionOf(body);
  return { version: v, markup: html`<div id="${id}"${attrs({ class: className, 'hx-get': `${url}?v=${v}`, 'hx-trigger': 'every 5s', 'hx-swap': 'outerHTML' })}>${body}</div>` };
}

/** What the use case adds to the dashboard. */
function features() {
  const u = useCase();
  const plan = String(u.plan || 'developer');
  return {
    u, plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
    pay: u.copy.pay ?? null, paid: paidBookings(), provider: payments()?.provider ?? null,
    shop: products().products.length ? u.copy.shop ?? {} : null,
    observer: u.observer ? u.copy.observer ?? {} : null,
  };
}

/** The tabs: key → label (orders only for use cases that sell). */
export function tabNames() {
  const { u, shop } = features();
  /** @type {Record<string, string>} */
  const tabs = { today: f(u.copy.host.upcoming), settings: 'Meeting settings' };
  if (shop) tabs.orders = f(shop.orders || 'Orders');
  return { ...tabs, webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };
}

// ---- Sign in -------------------------------------------------------------------------------------------------------

export function loginForm(/** @type {string | null} */ error = null) {
  const u = useCase();
  const hint = mode() === 'demo' ? env.hostCode : null;
  return html`<form class="card" style="max-width: 440px" id="host-login" hx-post="/host/login" hx-swap="outerHTML">
  <h1 style="font-size: 28px">${f(u.copy.host.title)}</h1>
  <p class="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).${hint && html` In demo mode it is <code>${hint}</code>.`}</p>
  ${error ? html`<div class="alert error" role="alert" data-login-error>${error}</div>` : html`<div hidden data-login-error></div>`}
  <div class="field"><label for="code">Host code</label><input class="input" id="code" name="code" type="password" autocomplete="current-password" value="${hint ?? ''}" required></div>
  <button class="btn" type="submit">Sign in</button>
</form>`;
}

// ---- Today: waiting, upcoming, new session ---------------------------------------------------------------------------

/** "Paid" / "Not paid yet" for one booking, "Paid 2" / "Not paid yet 1" for a session's bookings (paid use cases). */
function paymentBadges(/** @type {{ paymentStatus?: string }[]} */ bookings) {
  const { paid, pay } = features();
  if (!paid || !pay || !bookings.length) return null;
  const nPaid = bookings.filter((b) => b.paymentStatus === 'paid').length;
  const nUnpaid = bookings.filter((b) => b.paymentStatus === 'unpaid').length;
  const n = (/** @type {number} */ count) => (bookings.length > 1 ? ` ${count}` : '');
  return html`${nPaid > 0 && html`<span class="badge live">${pay.paid}${n(nPaid)}</span>`}${nUnpaid > 0 && html`<span class="badge wait">${pay.unpaid}${n(nUnpaid)}</span>`}`;
}

const sessionLinks = (/** @type {string} */ sessionId, /** @type {boolean} */ primary) => {
  const { u, observer } = features();
  return html`<a class="${primary ? 'btn small' : 'btn ghost small'}" href="/host/session/${sessionId}">${f(u.copy.host.join)}</a>${observer && html`<a class="btn ghost small" data-observe="${sessionId}" href="/host/session/${sessionId}/observe">${observer.button}</a>`}`;
};

/** Who is waiting and what is coming (polled). @param {Overview} data */
export function todayLists(data) {
  const { u, observer } = features();
  const c = u.copy.host;
  const tz = env.timezone;
  const admit = (/** @type {string} */ id) => attrs({ 'hx-post': `/host/bookings/${id}/admit`, 'hx-target': '#today-lists', 'hx-swap': 'outerHTML', 'hx-disabled-elt': 'this' });
  const body = html`${(u.admit || data.waiting.length > 0) && html`<section class="card" aria-labelledby="waiting-title">
    <h2 id="waiting-title" style="font-size: 20px">${f(c.waiting)} <span class="badge wait">${data.waiting.length}</span></h2>
    ${data.waiting.length === 0 ? html`<p class="muted">Nobody is waiting.</p>` : html`<div class="list">${data.waiting.map(({ booking, session }) => html`<div class="row">
      <span class="who"><strong>${booking.name}</strong><span class="muted">${session.title} · ${formatTime(session.startsAt, tz)}</span></span>
      <span style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">${paymentBadges([booking])}<button class="btn small" type="button" data-admit="${booking.id}"${admit(booking.id)}>${f(c.admit)}</button>${sessionLinks(session.id, false)}</span>
    </div>`)}</div>`}
  </section>`}
  <section class="card" aria-labelledby="upcoming-title">
    <h2 id="upcoming-title" style="font-size: 20px">${f(c.upcoming)}</h2>
    ${observer && html`<p class="muted" style="margin-top: -4px; font-size: 14px">${observer.button}: ${observer.hint}</p>`}
    ${data.upcoming.length === 0 ? html`<p class="muted">${f(c.empty)}</p>` : html`<div class="list">${data.upcoming.map(({ session, bookings }) => html`<div class="row">
      <span class="who"><strong>${session.title}</strong><span class="muted">${formatTime(session.startsAt, tz)} · ${session.durationMin} min · ${bookings.length ? bookings.map((b) => b.name).join(', ') : `No ${u.guestLabel.toLowerCase()}s yet`}</span></span>
      <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">${session.status === 'live' && html`<span class="badge live">Live</span>`}${data.mode === 'live' && session.hasMeeting && html`<span class="badge">${f(u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour')}</span>`}${paymentBadges(bookings)}${sessionLinks(session.id, true)}</span>
    </div>`)}</div>`}
  </section>`;
  return polled('today-lists', '/host/today', body, 'list');
}

/** New class / webinar (group and webinar use cases). Times are in the kit's time zone. */
export function addSessionForm(oob = false) {
  const u = useCase();
  const noun = vars().noun;
  const field = (/** @type {string} */ id, /** @type {string} */ label, /** @type {Html} */ input) => html`<div class="field"><label for="${id}">${label}</label>${input}</div>`;
  return html`<form class="card" aria-labelledby="add-title" id="add-session" hx-post="/host/sessions" hx-target="#today-lists" hx-swap="outerHTML"${attrs({ 'hx-swap-oob': oob ? 'true' : null })}>
  <h2 id="add-title" style="font-size: 20px">New ${noun}</h2>
  ${field('title', 'Title', html`<input class="input" id="title" name="title" required maxlength="120">`)}
  ${field('startsAt', `Starts (${env.timezone})`, html`<input class="input" id="startsAt" name="startsAt" type="datetime-local" required>`)}
  ${field('durationMin', 'Length (minutes)', html`<input class="input" id="durationMin" name="durationMin" type="number" min="5" max="480" value="${u.session.durationMin}">`)}
  ${field('capacity', 'Seats', html`<input class="input" id="capacity" name="capacity" type="number" min="1" value="${u.session.capacity}">`)}
  <button class="btn" type="submit">Add ${noun}</button>
</form>`;
}

/** @param {Overview} data */
function todayPanel(data) {
  const u = useCase();
  const canAdd = u.flow === 'group' || u.flow === 'webinar';
  return html`<div class="layout-2">
  ${todayLists(data).markup}
  ${canAdd ? addSessionForm() : html`<aside class="card">
    <h2 style="font-size: 20px">Share your booking page</h2>
    <p class="muted">${u.guestLabel}s book on <a href="/book">/book</a>. You see them here as soon as they book${u.admit ? ' or check in' : ''}.</p>
  </aside>`}
</div>`;
}

// ---- Orders (use cases that sell or take gifts) ------------------------------------------------------------------------

/** @param {Overview} data */
export function ordersList(data) {
  const { shop, pay } = features();
  const orders = data.orders ?? [];
  const body = orders.length === 0
    ? html`<p class="muted">${f(shop?.empty || 'No orders yet.')}</p>`
    : html`<div class="list">${orders.map((o) => html`<div class="row">
    <span class="who"><strong>${o.buyerName}</strong><span class="muted">${o.productName} × ${o.quantity} · ${o.buyerEmail}</span></span>
    <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap"><strong>${formatMoney(o.amount, o.currency)}</strong><span class="${o.status === 'paid' ? 'badge live' : 'badge wait'}">${o.status === 'paid' ? pay?.paid ?? 'Paid' : pay?.unpaid ?? 'Not paid yet'}</span><span class="muted" style="font-size: 14px">${formatTime(o.createdAt)}</span></span>
  </div>`)}</div>`;
  return polled('orders-list', '/host/orders', body);
}

/** @param {Overview} data */
function ordersPanel(data) {
  const { shop, provider } = features();
  return html`<section class="card">
  <h2 style="font-size: 20px">${f(shop?.orders || 'Orders')}</h2>
  <p class="muted">The latest 20. Buyers pay on the home and meeting pages${provider === 'stripe' ? ' with Stripe Checkout.' : html`: test payments, nothing is charged (set <code>STRIPE_SECRET_KEY</code> for real ones).`}</p>
  ${ordersList(data).markup}
</section>`;
}

// ---- Webhooks ------------------------------------------------------------------------------------------------------------

/** @param {Overview} data */
export function eventsList(data) {
  const body = data.events.length === 0
    ? html`<p class="muted">No events yet.</p>`
    : html`<div class="list">${data.events.map((ev) => html`<div class="row">
    <span class="who"><strong class="mono">${ev.type}</strong><span class="muted">${ev.meetingId || '—'}</span></span>
    <span class="muted">${formatTime(ev.receivedAt)}</span>
  </div>`)}</div>`;
  return polled('events-list', '/host/events', body);
}

/** @param {Overview} data */
export function webhooksPanel(data) {
  return html`<section class="card" id="webhooks-panel">
  <div class="cta-row"><h2 style="font-size: 20px; margin: 0">Webhook events</h2><button class="btn small" type="button" data-webhook-test hx-post="/host/webhook-test" hx-target="#webhooks-panel" hx-swap="outerHTML" hx-disabled-elt="this">Send a test webhook</button></div>
  <p class="muted" style="margin-top: 10px">Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event's signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
  ${eventsList(data).markup}
</section>`;
}

// ---- Contacts and recordings (from Meet Hour in live mode) -----------------------------------------------------------------

/** The panel; its list loads right after (GET /host/list/<which>). */
function listPanel(/** @type {'contacts' | 'recordings'} */ which) {
  return html`<section class="card">
  <h2 style="font-size: 20px">${which === 'contacts' ? 'Contacts' : 'Recordings'}</h2>
  <div hx-get="/host/list/${which}" hx-trigger="load" hx-swap="outerHTML"><p class="muted">Loading…</p></div>
</section>`;
}

/**
 * @param {'contacts' | 'recordings'} which
 * @param {{ name: string, email?: string, date?: string, duration?: string }[] | null} list
 * @param {string | null} error
 */
export function listBody(which, list, error = null) {
  if (error) return html`<div class="alert error" role="alert">${error}</div>`;
  if (!list?.length) {
    return html`<p class="muted">${which === 'recordings'
      ? (mode() === 'live' ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).')
      : 'No contacts yet.'}</p>`;
  }
  return html`<div class="list">${list.map((item) => html`<div class="row">
  <span class="who"><strong>${item.name}</strong><span class="muted">${item.email ?? item.date ?? ''}</span></span>
  ${item.duration && html`<span class="muted">${item.duration}</span>`}
</div>`)}</div>`;
}

// ---- Meeting settings -------------------------------------------------------------------------------------------------------
// This kit's meeting look and behaviour, in Meet Hour's own terms:
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on;
//    otherwise your account's saved Config Settings apply).
// Saved in the kit's store; used from the next join on (web and mobile). Every change asks the server for the preview
// again (POST /host/settings/preview); Save and "Use the use case's settings" answer the whole panel.

/** Groups as on the Conference UI Settings page. */
const GROUPS = /** @type {[string, string[]][]} */ ([
  ['Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']],
  ['Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']],
  ['Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']],
  ['Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']],
  ['Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']],
  ['More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']],
]);

/** @typedef {Pick<Settings, 'toolbar' | 'config' | 'themeColors' | 'configSource' | 'meetingOptions'>} Draft */

const labelsOf = () => Object.fromEntries(catalog().conference.toolbar.map((t) => [t.value, t.label]));
const optionKey = (/** @type {string} */ key) => `config.${key}`;

/** The Config Settings fields (disabled while the account's Config Settings are used). @param {Draft} draft */
export function configFields(draft, oob = false) {
  return html`<fieldset id="config-fields" style="border: 0; padding: 0; margin: 0"${attrs({ disabled: draft.configSource !== 'kit', 'hx-swap-oob': oob ? 'true' : null })}>
  ${catalog().conference.configOptions.map((o) => {
    const id = `c-${o.key}`;
    const value = draft.config[o.key];
    if (o.kind === 'bool') {
      return html`<div class="field setting"><input type="hidden" name="${optionKey(o.key)}" value="false"><label class="switch"><input type="checkbox" id="${id}" name="${optionKey(o.key)}" value="true"${attrs({ checked: value === true })}> <span>${o.label}</span></label></div>`;
    }
    if (o.kind === 'enum') {
      const label = (/** @type {string} */ v) => (v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`);
      return html`<div class="field setting"><label for="${id}">${o.label}</label><select id="${id}" class="input" name="${optionKey(o.key)}"><option value="">Not set</option>${(o.values ?? []).map((v) => html`<option value="${v}"${attrs({ selected: String(value ?? '') === v })}>${label(v)}</option>`)}</select></div>`;
    }
    return html`<div class="field setting"><label for="${id}">${o.label}</label><input id="${id}" class="input" type="number" name="${optionKey(o.key)}"${attrs({ min: o.min ?? null, max: o.max ?? null })} value="${Number(value ?? 0)}"></div>`;
  })}
</fieldset>`;
}

/** Which Config Settings the fields on the page were drawn for (the preview redraws them when that changes). */
export function shownSource(/** @type {Draft} */ draft, oob = false) {
  return html`<input type="hidden" name="shownSource" id="shown-source" value="${draft.configSource}"${attrs({ 'hx-swap-oob': oob ? 'true' : null })}>`;
}

/** @param {Draft} draft */
export function hdNote(draft, oob = false) {
  const hd = ['1080', '2160'].includes(String(draft.config.customResolution ?? ''));
  return html`<p class="muted" id="hd-note" style="font-size: 14px"${attrs({ hidden: !hd, 'hx-swap-oob': oob ? 'true' : null })}>Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</p>`;
}

/** The mini meeting: the toolbar's first 14 buttons and the colours. @param {Draft} draft */
export function settingsPreview(draft) {
  const labels = labelsOf();
  const c = theme().colors;
  const style = `--mm: ${draft.themeColors ? c.dark : '#111827'}; --mm-accent: ${draft.themeColors ? c.primary : '#4b6790'}`;
  return html`<section class="card" aria-labelledby="pv-title" id="settings-preview">
  <h2 id="pv-title" style="font-size: 20px">Preview</h2>
  <div class="mini-meeting" style="${style}"><div class="mm-stage"><span></span><span></span></div><div class="mm-bar">${draft.toolbar.slice(0, 14).map((v) => html`<span title="${labels[v] || v}"${attrs({ class: v === 'hangup' ? 'end' : null })}>${(labels[v] || v).slice(0, 1)}</span>`)}${draft.toolbar.length > 14 && html`<span>+${draft.toolbar.length - 14}</span>`}</div></div>
  <p class="muted" style="font-size: 14px; margin-top: 10px">${draft.toolbar.length} buttons · meeting options: ${draft.meetingOptions.join(', ') || 'none'}</p>
</section>`;
}

/** @param {{ draft: Draft, status?: string | null, problem?: string | null }} o */
export function settingsPanel({ draft, status = null, problem = null }) {
  const labels = labelsOf();
  const known = new Set(catalog().conference.toolbar.map((t) => t.value));
  const placed = new Set(GROUPS.flatMap(([, v]) => v));
  const rest = catalog().conference.toolbar.map((t) => t.value).filter((v) => !placed.has(v));
  const grouped = [...GROUPS.map(([name, values]) => /** @type {[string, string[]]} */ ([name, values.filter((v) => known.has(v))])), /** @type {[string, string[]]} */ (['Other', rest])].filter(([, v]) => v.length);
  const live = mode() === 'live';
  const c = theme().colors;
  const radio = (/** @type {string} */ value, /** @type {string} */ text, /** @type {boolean} */ disabled) => html`<label class="radio"><input type="radio" name="configSource" value="${value}"${attrs({ checked: draft.configSource === value, disabled })}>${text}</label>`;
  const button = (/** @type {string} */ action, /** @type {string} */ url) => attrs({ 'data-action': action, id: `settings-${action}`, 'hx-post': url, 'hx-target': '#settings-panel', 'hx-swap': 'outerHTML' });
  return html`<div id="settings-panel">
<form id="settings-form" hx-post="/host/settings/preview" hx-trigger="change" hx-target="#settings-preview" hx-swap="outerHTML">
<div class="layout-2">
  <div class="list">
    <section class="card" aria-labelledby="tb-title">
      <h2 id="tb-title" style="font-size: 20px">Toolbar buttons</h2>
      <p class="muted">The same buttons as Dashboard › Conference UI Settings. Sent as <code>ui_config.TOOLBAR_BUTTONS</code> with every join, on top of your account's saved settings.</p>
      ${grouped.map(([name, values]) => html`<fieldset class="chips-group">
        <legend>${name}</legend>
        <div class="chips">${values.map((v) => html`<label class="chip"><input type="checkbox" name="toolbar" value="${v}"${attrs({ checked: draft.toolbar.includes(v) })}><span>${labels[v] || v}</span></label>`)}</div>
      </fieldset>`)}
    </section>
    <section class="card" aria-labelledby="cfg-title">
      <h2 id="cfg-title" style="font-size: 20px">Joining and video</h2>
      <p class="muted">Dashboard › Config Settings.</p>
      <div class="field" role="radiogroup" aria-label="Which Config Settings meetings use">
        ${radio('kit', " This kit's settings (below)", false)}
        ${radio('account', ` My account's Config Settings${!live ? ' (with your own keys)' : ''}`, !live)}
      </div>
      ${shownSource(draft)}
      ${configFields(draft)}
      ${hdNote(draft)}
    </section>
  </div>
  <aside class="list">
    <section class="card" aria-labelledby="look-title">
      <h2 id="look-title" style="font-size: 20px">Colours</h2>
      <input type="hidden" name="themeColors" value="false">
      <label class="switch"><input type="checkbox" name="themeColors" value="true"${attrs({ checked: draft.themeColors })}> <span>Use this kit's theme colours in the meeting</span></label>
      <div class="swatches" aria-hidden="true">${[c.primary, c.dark, c.accent].map((color) => html`<span style="background: ${color}"></span>`)}</div>
      <p class="muted" style="font-size: 14px">Sets <code>ACCENT1_COLOR</code>, <code>SECONDARY_COLOR</code>, <code>ACCENT2_COLOR</code> and <code>BRAND_WATERMARK_BACKGROUND</code>. Off: your account's Conference UI colours.</p>
    </section>
    ${settingsPreview(draft)}
    <div data-messages id="settings-messages">${alerts(problem, status)}</div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap">
      <button class="btn" type="button"${button('save', '/host/settings')}>Save meeting settings</button>
      <button class="btn ghost" type="button"${button('reset', '/host/settings/reset')}>Use the use case's settings</button>
    </div>
  </aside>
</div>
</form>
</div>`;
}

// ---- Dashboard ------------------------------------------------------------------------------------------------------------

/**
 * The tabs and the open panel (#host-body).
 * @param {string} tab @param {{ data: Overview, draft: Draft }} o
 */
export function hostBody(tab, { data, draft }) {
  const names = tabNames();
  const panel = tab === 'settings' ? settingsPanel({ draft })
    : tab === 'orders' ? ordersPanel(data)
      : tab === 'webhooks' ? webhooksPanel(data)
        : tab === 'contacts' || tab === 'recordings' ? listPanel(tab)
          : todayPanel(data);
  return html`<div id="host-body">
  <div class="tabs" role="tablist">${Object.entries(names).map(([key, label]) => html`<button type="button" role="tab" id="tab-${key}" aria-selected="${String(tab === key)}" data-tab="${key}"${attrs({
    'hx-get': `/host/tab/${key}`, 'hx-target': '#host-body', 'hx-swap': 'outerHTML', 'hx-replace-url': key === 'today' ? '/host' : `/host?tab=${key}`,
  })}>${label}</button>`)}</div>
  <div data-panel>${panel}</div>
</div>`;
}

/** The alerts above the tabs; actions answer it out of band (hx-swap-oob) to show or clear a message. */
export function hostAlerts(/** @type {string | null} */ error = null, /** @type {string | null} */ note = null, oob = false) {
  return html`<div data-alerts id="host-alerts"${attrs({ 'hx-swap-oob': oob ? 'true' : null })}>${alerts(error, note)}</div>`;
}

/** @param {{ signedIn: boolean, tab: string, data?: Overview, draft?: Draft }} o */
export function hostPage({ signedIn, tab, data, draft }) {
  const { u, plan, planBadge } = features();
  const body = !signedIn || !data || !draft ? loginForm() : html`<div class="page-head">
    <div><h1>${f(u.copy.host.title)}</h1>
      <p class="muted" style="margin: 6px 0 0">${data.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.'}</p>
      ${planBadge && html`<p style="margin: 8px 0 0"><span class="badge plan" data-plan="${plan}">${planBadge}</span></p>`}
    </div>
    <button class="btn ghost small" type="button" hx-post="/host/logout">Sign out</button>
  </div>
  ${hostAlerts()}
  ${hostBody(tab, { data, draft })}`;
  return layout({ title: 'Host dashboard', body: html`<div class="page"><div class="wrap"><div id="host">${body}</div></div></div>` });
}
