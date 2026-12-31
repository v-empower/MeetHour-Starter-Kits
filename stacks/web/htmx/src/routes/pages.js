// The pages and their htmx fragments. Pages are whole HTML documents; fragments are the pieces htmx asks for (hx-get /
// hx-post) and swaps into the page. Both call src/lib/service.js directly: the same rules as the kit API, rendered as
// HTML instead of JSON. Fragment answers use the htmx response headers: HX-Redirect (go to another page, or to Stripe
// Checkout), HX-Retarget / HX-Reswap (show an error somewhere else), 422 for a form with its error, 204 for "nothing
// changed" (the polls) and 286 for "stop asking" (htmx stops a poll on 286).
import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { catalog, env, fill, useCase, vars } from '../lib/kit.js';
import * as kit from '../lib/service.js';
import * as look from '../lib/conference.js';
import { failure, KitError } from '../lib/errors.js';
import { clearHostCookie, isHost, localPort, origin, setHostCookie } from './api.js';
import { html } from '../views/html.js';
import { homePage } from '../views/home.js';
import { bookPage, details, picker } from '../views/book.js';
import { waitingPage, waitingStatus } from '../views/waiting.js';
import { guestMeeting, hostMeeting, hostSessionPage, meetingEnded, payCard, visitPage } from '../views/visit.js';
import { shopStatus } from '../views/shop.js';
import {
  addSessionForm, configFields, eventsList, hdNote, hostAlerts, hostBody, hostPage, listBody, loginForm, ordersList, settingsPanel, settingsPreview,
  shownSource, tabNames, todayLists, webhooksPanel,
} from '../views/host.js';
import { joinProblem } from '../views/parts.js';

/** @typedef {import('hono').Context} Context */
/** @typedef {import('../views/html.js').Html} Html */

const NO_STORE = { 'Cache-Control': 'no-store' };
/** Ids in page links: letters, digits, _ and - (anything else is a 404). */
const ID = /^[A-Za-z0-9_-]+$/;

/** A page or a fragment. */
const send = (/** @type {Context} */ c, /** @type {Html} */ markup, status = 200, /** @type {Record<string, string>} */ headers = {}) => c.html(markup.value, /** @type {any} */ (status), { ...NO_STORE, ...headers });
/** Tell htmx to open another page (or Stripe Checkout). */
const hxRedirect = (/** @type {Context} */ c, /** @type {string} */ url) => c.body(null, 200, { ...NO_STORE, 'HX-Redirect': url });
const nothingNew = (/** @type {Context} */ c) => c.body(null, 204, NO_STORE);
const stopPolling = (/** @type {Context} */ c) => c.body(null, /** @type {any} */ (286), NO_STORE);

/** The page htmx sent the request from (HX-Current-URL), or null. */
function currentUrl(/** @type {Context} */ c) {
  try {
    return new URL(c.req.header('hx-current-url') ?? '');
  } catch {
    return null;
  }
}

/** A form value (the last one when there are several). */
const one = (/** @type {unknown} */ v) => (Array.isArray(v) ? String(v.at(-1) ?? '') : typeof v === 'string' ? v : '');
/** Every value of a form field. */
const many = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : v == null ? [] : [v]).filter((x) => typeof x === 'string');
/** The posted form (htmx sends application/x-www-form-urlencoded). @returns {Promise<Record<string, unknown>>} */
const formOf = async (/** @type {Context} */ c) => /** @type {Record<string, unknown>} */ (await c.req.parseBody({ all: true }).catch(() => ({})));

/** The error's message the way the kit API words it. */
const problemOf = (/** @type {unknown} */ e) => failure(e)[1];

/** The guest's private booking token: ?t= on the page, X-Booking-Token (hx-headers) on its fragments. */
const tokenOf = (/** @type {Context} */ c) => c.req.query('t') ?? c.req.header('x-booking-token') ?? '';

export const pages = new Hono();

// ---- Shop (live shopping, fundraising) --------------------------------------------------------------------------------
// This browser's orders (id + private order token, at most 5) are kept in an httpOnly cookie.

const ORDERS = 'kit_orders';

/** @returns {{ id: string, token: string }[]} */
function keptOrders(/** @type {Context} */ c) {
  try {
    const list = JSON.parse(Buffer.from(getCookie(c, ORDERS) ?? '', 'base64url').toString('utf8') || '[]');
    return Array.isArray(list) ? list.filter((o) => o && typeof o.id === 'string' && typeof o.token === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

function keepOrder(/** @type {Context} */ c, /** @type {string} */ id, /** @type {string} */ token) {
  const list = [{ id, token }, ...keptOrders(c).filter((o) => o.id !== id)].slice(0, 5);
  setCookie(c, ORDERS, Buffer.from(JSON.stringify(list)).toString('base64url'), {
    httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 30 * 86_400, secure: origin(c).startsWith('https://'),
  });
  return list;
}

/** The shop panel's data, or null when the use case sells nothing. */
function shop() {
  const list = kit.products().products;
  if (!list.length) return null;
  const u = useCase();
  return { products: list, copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: kit.payments()?.provider ?? 'test', vars: vars() };
}

/**
 * The status box: this browser's orders; back from Stripe Checkout (?checkout=order) it asks again every 4 seconds for a
 * minute while one is unpaid (the kit asks Stripe), then says thank you.
 * @param {Context} c
 * @param {{ kept?: { id: string, token: string }[], message?: import('../views/shop.js').ShopStatus['message'] }} o
 * @returns {Promise<import('../views/shop.js').ShopStatus>}
 */
async function shopState(c, { kept = keptOrders(c), message = null } = {}) {
  const found = await Promise.all(kept.map((o) => kit.getOrder(o.id, o.token).then((r) => r.order).catch(() => null)));
  const orders = /** @type {import('../views/shop.js').OrderView[]} */ (found.filter(Boolean));
  const back = c.req.query('checkout') === 'order' || currentUrl(c)?.searchParams.get('checkout') === 'order';
  const since = Number(c.req.query('since')) || Date.now();
  const u = useCase();
  let poll = null;
  if (back && !message && orders.some((o) => o.status === 'unpaid')) {
    message = { kind: 'back', text: u.copy.pay?.back ?? '' };
    if (Date.now() - since < 60_000) poll = { since };
  } else if (back && !message && orders.length) {
    message = { kind: 'ok', text: fill(u.copy.shop?.ordered, vars()) };
  }
  return { orders, message, poll };
}

pages.post('/shop/orders', async (c) => {
  const panel = shop();
  if (!panel) return c.notFound();
  const form = await formOf(c);
  // Stripe sends the buyer back to the page they bought on.
  const path = currentUrl(c)?.pathname ?? '/';
  const returnUrl = `${env.publicUrl || origin(c)}${path}?checkout=order`;
  try {
    const r = await kit.createOrder({ productId: one(form.productId), quantity: one(form.quantity), name: one(form.name), email: one(form.email), returnUrl }, origin(c));
    const kept = keepOrder(c, r.order.id, r.orderToken);
    if ('checkoutUrl' in r && r.checkoutUrl) return hxRedirect(c, r.checkoutUrl);
    return send(c, shopStatus(panel, await shopState(c, { kept, message: { kind: 'ok', text: fill(panel.copy.ordered, vars()) } })));
  } catch (e) {
    return send(c, shopStatus(panel, await shopState(c, { message: { kind: 'error', text: problemOf(e).message } })), 422);
  }
});

pages.get('/shop/orders', async (c) => {
  const panel = shop();
  if (!panel) return c.notFound();
  const state = await shopState(c);
  return send(c, shopStatus(panel, state));
});

// ---- Home and booking -------------------------------------------------------------------------------------------------

pages.get('/', async (c) => {
  const panel = shop();
  return send(c, homePage({ shop: panel && { ...panel, status: await shopState(c) } }));
});

/** The day (YYYY-MM-DD) of an instant in the kit's time zone ('' for something that is not a time). */
function dayOf(/** @type {number | string} */ time) {
  const t = typeof time === 'number' ? time : Date.parse(time);
  return Number.isNaN(t) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: env.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
}

/** The next `count` weekdays (YYYY-MM-DD) in the kit's time zone, from today. */
function weekdays(count = 7) {
  /** @type {string[]} */
  const out = [];
  for (let t = Date.now(); out.length < count; t += 86_400_000) {
    const d = dayOf(t);
    const weekday = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !out.includes(d)) out.push(d);
  }
  return out;
}

/**
 * The booking picker with the visitor's choice: a day and a time (one_to_one), a session (group, webinar).
 * @param {{ date?: string, at?: string, session?: string }} choice
 * @returns {import('../views/book.js').Picker}
 */
function pickerFor({ date = '', at = '', session = '' }) {
  const flow = useCase().flow;
  if (flow === 'one_to_one') {
    const days = weekdays();
    const day = days.includes(date) ? date : days[0];
    const slots = kit.slots(day).slots;
    return { flow, days, day, slots, at: slots.some((s) => s.available && s.startsAt === at) ? at : '' };
  }
  if (flow === 'group' || flow === 'webinar') {
    const sessions = kit.sessions().sessions;
    const pick = sessions.find((s) => s.id === session && s.seatsLeft > 0)?.id ?? sessions.find((s) => s.seatsLeft > 0)?.id ?? '';
    return { flow, sessions, pick };
  }
  return { flow: 'queue' };
}

pages.get('/book', (c) => send(c, bookPage({ picker: pickerFor({}) })));

pages.get('/book/picker', (c) => send(c, picker(pickerFor({ date: c.req.query('date'), at: c.req.query('at'), session: c.req.query('session') }))));

pages.post('/book', async (c) => {
  const form = await formOf(c);
  const u = useCase();
  const values = { name: one(form.name), email: one(form.email), notes: one(form.notes) };
  const startsAt = one(form.startsAt);
  const sessionId = one(form.sessionId);
  const refused = (/** @type {string} */ message, refresh = false) => send(c, html`${details({ error: message, values })}${refresh && picker(pickerFor({ date: dayOf(startsAt) }), true)}`, 422);
  if (u.flow !== 'queue' && !(u.flow === 'one_to_one' ? startsAt : sessionId)) {
    return refused(u.flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.');
  }
  try {
    const r = await kit.createBooking({ ...values, ...(u.flow === 'one_to_one' ? { startsAt } : {}), ...(u.flow === 'group' || u.flow === 'webinar' ? { sessionId } : {}) });
    return hxRedirect(c, `/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
  } catch (e) {
    // Taken, full or gone: show the error and the times (of the same day) or sessions as they are now.
    return refused(problemOf(e).message, e instanceof KitError && [404, 409].includes(e.status));
  }
});

// ---- Waiting room -------------------------------------------------------------------------------------------------------

/** The booking for the waiting room, or the reason it cannot be shown. */
async function bookingState(/** @type {string} */ id, /** @type {string} */ token) {
  try {
    return { data: await kit.getBooking(id, token), error: null };
  } catch (e) {
    return { data: null, error: problemOf(e).message };
  }
}

/** Admitted (use cases with admit) and nothing left to pay: the meeting page opens. */
const readyToJoin = (/** @type {{ booking: Record<string, any> } | null} */ data) => Boolean(data && useCase().admit
  && ['admitted', 'joined'].includes(data.booking.status) && data.booking.paymentStatus !== 'unpaid');

const visitUrl = (/** @type {string} */ id, /** @type {string} */ token) => `/visit/${id}?t=${encodeURIComponent(token)}`;
/** Back from Stripe Checkout (?checkout=1 on the page). */
const backFromCheckout = (/** @type {Context} */ c) => Boolean(c.req.query('checkout') || currentUrl(c)?.searchParams.get('checkout'));

pages.get('/visit/:id/waiting', async (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return c.notFound();
  const token = tokenOf(c);
  const state = await bookingState(id, token);
  if (readyToJoin(state.data)) return c.redirect(visitUrl(id, token), 303);
  return send(c, waitingPage({ id, token, ...state, back: backFromCheckout(c) }));
});

pages.get('/visit/:id/waiting/status', async (c) => {
  const id = c.req.param('id');
  const token = tokenOf(c);
  const state = await bookingState(id, token);
  if (readyToJoin(state.data)) return hxRedirect(c, visitUrl(id, token));
  const { markup, version } = waitingStatus({ id, token, ...state, back: backFromCheckout(c) });
  return version === c.req.query('v') ? nothingNew(c) : send(c, markup);
});

pages.post('/visit/:id/checkin', async (c) => {
  const id = c.req.param('id');
  const token = tokenOf(c);
  let error = null;
  try {
    kit.checkin(id, token);
  } catch (e) {
    error = problemOf(e).message;
  }
  const state = await bookingState(id, token);
  if (readyToJoin(state.data)) return hxRedirect(c, visitUrl(id, token));
  return send(c, waitingStatus({ id, token, ...state, error: error ?? state.error }).markup);
});

// ---- Paying for a booking (waiting room or meeting page) ------------------------------------------------------------------

pages.post('/visit/:id/pay', async (c) => {
  const id = c.req.param('id');
  const token = tokenOf(c);
  const from = one((await formOf(c)).from) === 'visit' ? 'visit' : 'waiting';
  const page = from === 'visit' ? `/visit/${id}` : `/visit/${id}/waiting`;
  const returnUrl = `${env.publicUrl || origin(c)}${page}?t=${encodeURIComponent(token)}&checkout=1`;
  try {
    const r = await kit.pay(id, token, { returnUrl }, origin(c));
    if ('checkoutUrl' in r && r.checkoutUrl) return hxRedirect(c, r.checkoutUrl);
    if (from === 'visit') return joinAnswer(c, id, token);
    const state = await bookingState(id, token);
    if (readyToJoin(state.data)) return hxRedirect(c, visitUrl(id, token));
    return send(c, waitingStatus({ id, token, ...state }).markup);
  } catch (e) {
    const message = problemOf(e).message;
    const state = await bookingState(id, token);
    if (from === 'visit' && state.data) return send(c, payCard({ id, ...state.data, error: message }), 422);
    return send(c, waitingStatus({ id, token, ...state, payError: message }).markup, 422);
  }
});

// ---- The meeting page ---------------------------------------------------------------------------------------------------

pages.get('/visit/:id', async (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return c.notFound();
  const panel = shop();
  return send(c, visitPage({ id, token: tokenOf(c), shop: panel, shopStatus: panel ? await shopState(c) : undefined }));
});

/**
 * The guest's join: the meeting, or the payment step of an unpaid booking, or the waiting room (not admitted yet), or
 * why the meeting could not open. A poll back from Stripe Checkout (since) gets 204 while still unpaid, 286 after a
 * minute.
 */
async function joinAnswer(/** @type {Context} */ c, /** @type {string} */ id, /** @type {string} */ token, since = 0) {
  try {
    const { join } = await kit.join(id, token);
    return send(c, guestMeeting(id, join));
  } catch (e) {
    const { error, message } = problemOf(e);
    if (error === 'not_admitted') return hxRedirect(c, `/visit/${id}/waiting?t=${encodeURIComponent(token)}`);
    if (error === 'payment_required') {
      if (since) return Date.now() - since < 80_000 ? nothingNew(c) : stopPolling(c);
      const state = await bookingState(id, token);
      if (state.data) {
        const back = backFromCheckout(c);
        return send(c, payCard({ id, ...state.data, back, since: back ? Date.now() : null }));
      }
    }
    return send(c, joinProblem(error, message));
  }
}

pages.post('/visit/:id/join', async (c) => {
  const since = Number(one((await formOf(c)).since)) || 0;
  return joinAnswer(c, c.req.param('id'), tokenOf(c), since);
});

pages.get('/visit/:id/left', (c) => send(c, meetingEnded()));

// ---- Host dashboard -------------------------------------------------------------------------------------------------------

/** A host-only fragment: without the host code htmx opens the sign-in page instead. */
const hostOnly = (/** @type {(c: Context) => Promise<Response> | Response} */ handler) => async (/** @type {Context} */ c) => (isHost(c) ? handler(c) : c.body(null, 401, { ...NO_STORE, 'HX-Redirect': '/host' }));

/** The tab to show: a known one, else the first. */
const tabOf = (/** @type {string | undefined} */ tab) => (tab && Object.hasOwn(tabNames(), tab) ? tab : 'today');

/** An error from a host action, shown above the tabs. */
const hostRefused = (/** @type {Context} */ c, /** @type {unknown} */ e) => send(c, hostAlerts(problemOf(e).message), 422, { 'HX-Retarget': '#host-alerts', 'HX-Reswap': 'outerHTML' });

pages.get('/host', (c) => {
  const signedIn = isHost(c);
  return send(c, hostPage({ signedIn, tab: tabOf(c.req.query('tab')), ...(signedIn ? { data: kit.overview(), draft: look.settings() } : {}) }));
});

pages.post('/host/login', async (c) => {
  const code = one((await formOf(c)).code);
  if (!kit.hostAllowed(code, null)) return send(c, loginForm('That host code is not right.'), 422);
  setHostCookie(c);
  const here = currentUrl(c);
  return hxRedirect(c, here?.pathname === '/host' ? `/host${here.search}` : '/host');
});

pages.post('/host/logout', (c) => {
  clearHostCookie(c);
  return hxRedirect(c, '/host');
});

pages.get('/host/tab/:tab', hostOnly((c) => send(c, hostBody(tabOf(c.req.param('tab')), { data: kit.overview(), draft: look.settings() }))));

/** A polled list: 204 while it shows the same. */
const pollAnswer = (/** @type {Context} */ c, /** @type {{ version: string, markup: Html }} */ list) => (list.version === c.req.query('v') ? nothingNew(c) : send(c, list.markup));

pages.get('/host/today', hostOnly((c) => pollAnswer(c, todayLists(kit.overview()))));
pages.get('/host/orders', hostOnly((c) => pollAnswer(c, ordersList(kit.overview()))));
pages.get('/host/events', hostOnly((c) => pollAnswer(c, eventsList(kit.overview()))));

pages.post('/host/bookings/:id/admit', hostOnly((c) => {
  try {
    kit.admit(c.req.param('id'));
    return send(c, html`${todayLists(kit.overview()).markup}${hostAlerts(null, null, true)}`);
  } catch (e) {
    return hostRefused(c, e);
  }
}));

pages.post('/host/sessions', hostOnly(async (c) => {
  const form = await formOf(c);
  // datetime-local gives the wall-clock time; the kit's time zone makes it an instant.
  const local = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(one(form.startsAt));
  const startsAt = local ? new Date(kit.zoned(local[1], Number(local[2]), Number(local[3]), env.timezone)).toISOString() : '';
  try {
    await kit.createSession({ title: one(form.title), startsAt, durationMin: Number(one(form.durationMin)), capacity: Number(one(form.capacity)) });
    return send(c, html`${todayLists(kit.overview()).markup}${addSessionForm(true)}${hostAlerts(null, null, true)}`);
  } catch (e) {
    return hostRefused(c, e);
  }
}));

pages.post('/host/webhook-test', hostOnly(async (c) => {
  try {
    await kit.webhookTest(localPort(c));
    return send(c, html`${webhooksPanel(kit.overview())}${hostAlerts(null, 'Test webhook received and its signature checked.', true)}`);
  } catch (e) {
    return hostRefused(c, e);
  }
}));

pages.get('/host/list/:which', hostOnly(async (c) => {
  const which = c.req.param('which') === 'recordings' ? 'recordings' : 'contacts';
  try {
    const list = which === 'recordings' ? (await kit.hostRecordings()).recordings : (await kit.hostContacts()).contacts;
    return send(c, listBody(which, list));
  } catch (e) {
    return send(c, listBody(which, null, problemOf(e).message));
  }
}));

// ---- Meeting settings -------------------------------------------------------------------------------------------------------

/**
 * The Meeting settings form as a draft: the saved settings with the form's choices on top. Toolbar buttons keep their
 * saved order, newly ticked ones go last. Config fields are not sent while their fieldset is disabled (the account's
 * Config Settings): the saved ones stay.
 * @param {Record<string, unknown>} form
 */
function draftOf(form) {
  const saved = look.settings();
  const picked = many(form.toolbar);
  const source = one(form.configSource);
  const config = { ...saved.config };
  for (const o of catalog().conference.configOptions) {
    const v = form[`config.${o.key}`];
    if (v === undefined) continue;
    if (o.kind === 'bool') config[o.key] = many(v).includes('true');
    else if (o.kind === 'int') config[o.key] = Number(one(v)) || 0;
    else if (one(v) === '') delete config[o.key];
    else config[o.key] = one(v);
  }
  return {
    toolbar: [...saved.toolbar.filter((v) => picked.includes(v)), ...picked.filter((v) => !saved.toolbar.includes(v))],
    config,
    themeColors: form.themeColors === undefined ? saved.themeColors : many(form.themeColors).includes('true'),
    configSource: /** @type {'kit' | 'account'} */ (source === 'kit' || source === 'account' ? source : saved.configSource),
    meetingOptions: saved.meetingOptions,
  };
}

pages.post('/host/settings/preview', hostOnly(async (c) => {
  const form = await formOf(c);
  const draft = draftOf(form);
  // The Config Settings fields are drawn again only when they turn on or off (so the keyboard focus stays where it is).
  const fields = one(form.shownSource) !== draft.configSource ? html`${configFields(draft, true)}${shownSource(draft, true)}` : null;
  return send(c, html`${settingsPreview(draft)}${hdNote(draft, true)}${fields}`);
}));

pages.post('/host/settings', hostOnly(async (c) => {
  const draft = draftOf(await formOf(c));
  try {
    const saved = look.saveHostChoice({ toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource });
    return send(c, settingsPanel({ draft: saved, status: 'Saved. Meetings joined from now on use these settings.' }));
  } catch (e) {
    return send(c, settingsPanel({ draft, problem: problemOf(e).message }), 422);
  }
}));

pages.post('/host/settings/reset', hostOnly((c) => send(c, settingsPanel({ draft: look.resetHostChoice(), status: "Back to the use case's settings." }))));

// ---- The host's and the observer's meeting --------------------------------------------------------------------------------

pages.get('/host/session/:id', (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return c.notFound();
  if (!isHost(c)) return c.redirect('/host', 303);
  return send(c, hostSessionPage({ id, observer: false }));
});

pages.get('/host/session/:id/observe', (c) => {
  const id = c.req.param('id');
  if (!ID.test(id) || !useCase().observer) return c.notFound();
  if (!isHost(c)) return c.redirect('/host', 303);
  return send(c, hostSessionPage({ id, observer: true }));
});

/** The host joins as moderator; the observer (quality review) with the ghost toolbar. */
const hostJoin = (/** @type {boolean} */ observer) => hostOnly(async (c) => {
  try {
    const name = useCase().hostLabel;
    const { join } = observer ? await kit.hostObserve(c.req.param('id'), name) : await kit.hostJoin(c.req.param('id'), name);
    return send(c, hostMeeting(join, observer));
  } catch (e) {
    const { error, message } = problemOf(e);
    return send(c, joinProblem(error, message));
  }
});

pages.post('/host/session/:id/join', hostJoin(false));
pages.post('/host/session/:id/observe', hostJoin(true));
