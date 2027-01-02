// Meet Hour starter kit: the helpers every page uses. Plain JavaScript modules for the browser: no framework, no
// bundler, no build step. Each page (public/js/pages/*.js) imports what it needs from here:
//   config()      this kit's theme, use case, texts and payments (GET /api/kit/config)
//   api()         a call to the kit API (/api/kit/*) on this server (same origin: no CORS, the host cookie goes along)
//   html`...`     page markup from a template literal; every ${value} in it is escaped
//   show(), on()  put markup into an element, react to clicks and forms inside it
//   fill(), formatTime(), money(), icon()   texts, times, amounts and icons as the pages show them
import feather from './feather.js';

// ---- The kit API ---------------------------------------------------------------------------------------------------

/**
 * Call the kit API. JSON in and out; a failed answer throws an Error with the API's error code (e.code, for example
 * "payment_required"), the HTTP status (e.status) and the answer (e.body).
 * @param {string} path  for example '/api/kit/bookings'
 * @param {RequestInit & { headers?: Record<string, string> }} [init]
 */
export async function api(path, init = {}) {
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

/**
 * This kit's settings: the answer of GET /api/kit/config (mode, appName, theme, useCase, payments, timezone ...). The
 * server puts it into every page (<script id="kit-config">, see src/pages.js) so no extra request is needed; a page
 * without it asks the kit API.
 */
export async function config() {
  const inPage = document.getElementById('kit-config');
  return inPage ? JSON.parse(inPage.textContent || '{}') : api('/api/kit/config');
}

/** The words the use case's texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export function vars(/** @type {any} */ kit) {
  const u = kit.useCase;
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

// ---- Markup --------------------------------------------------------------------------------------------------------

const ENTITIES = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });

/** Text made safe to put into HTML (text or an attribute value). */
export function esc(/** @type {unknown} */ value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

/** Markup that is already safe (made by html`` or icon()): html`` puts it in as it is. */
class Markup {
  constructor(/** @type {string} */ text) { this.text = text; }
  toString() { return this.text; }
}

/** Trusted markup from this kit's own code (never from user input or an API answer). */
export const raw = (/** @type {string} */ text) => new Markup(String(text));

/**
 * html`<p class="muted">${text}</p>`: a piece of page markup. Every ${value} is escaped, so texts from the kit API
 * (names, titles, messages) can never become markup. Other html`` pieces and icon() go in as they are, arrays are
 * joined, and null, undefined and false leave nothing (so ${cond ? html`...` : null} works).
 */
export function html(/** @type {TemplateStringsArray} */ strings, /** @type {unknown[]} */ ...values) {
  let out = strings[0];
  values.forEach((value, i) => { out += piece(value) + strings[i + 1]; });
  return new Markup(out);
}

function piece(/** @type {unknown} */ value) {
  if (value == null || value === false) return '';
  if (Array.isArray(value)) return value.map(piece).join('');
  if (value instanceof Markup) return value.text;
  return esc(value);
}

/** Replace what an element shows with markup from html``. */
export function show(/** @type {Element} */ el, /** @type {Markup | string} */ markup) {
  el.innerHTML = String(markup);
}

/**
 * React to an event on anything inside root that matches selector, now and after root's markup is replaced (the
 * listener sits on root): on(root, 'click', '[data-pay]', (button, event) => ...).
 * @param {Element} root
 * @param {string} type
 * @param {string} selector
 * @param {(target: any, event: Event) => void} handler
 */
export function on(root, type, selector, handler) {
  root.addEventListener(type, (event) => {
    const target = /** @type {Element | null} */ (event.target)?.closest?.(selector);
    if (target && root.contains(target)) handler(target, event);
  });
}

/** A feather icon (decorative unless it has a label). Unknown names draw a circle. */
export function icon(/** @type {string} */ name, size = 22, /** @type {string | null} */ label = null) {
  const key = Object.hasOwn(feather, name) ? name : 'circle';
  const a11y = label != null ? html`aria-hidden="false" focusable="false" role="img" aria-label="${label}"` : raw('aria-hidden="true" focusable="false"');
  return html`<span style="display:inline-flex;line-height:0"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-${key}" ${a11y}>${raw(feather[key])}</svg></span>`;
}

// ---- Texts, times, amounts -----------------------------------------------------------------------------------------

/** Fill {noun}, {host}, {time} ... in a kit text and start it with a capital letter. */
export function fill(/** @type {unknown} */ text, /** @type {Record<string, unknown>} */ values = {}) {
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(values, k) ? String(values[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** "Wed 30 Dec, 10:00" in the kit's time zone. */
export function formatTime(/** @type {string} */ isoTime, /** @type {string} */ timeZone, locale = 'en-GB') {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}

/** An amount in minor units (cents) as the browser writes money: 2500 USD → "$25.00", 500 JPY → "¥500". */
export function money(/** @type {number} */ amount, /** @type {string} */ currency) {
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    return format.format(Number(amount) / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  } catch {
    return `${(Number(amount) / 100).toFixed(2)} ${currency || ''}`.trim();
  }
}

// ---- The address bar and this device ----------------------------------------------------------------------------

/** A value from the address's query (?t=...). */
export function param(/** @type {string} */ name) {
  return new URLSearchParams(location.search).get(name);
}

/** The id in the address: /visit/<id>, /visit/<id>/waiting, /host/session/<id>[/observe]. */
export function pathId() {
  return decodeURIComponent(location.pathname.split('/')[location.pathname.startsWith('/host/session/') ? 3 : 2] || '');
}

/** Go to another page (or to Stripe Checkout). */
export function go(/** @type {string} */ url) {
  location.assign(url);
}

export function rememberBooking(/** @type {string} */ id, /** @type {string} */ token) {
  try { localStorage.setItem(`kit-booking-${id}`, token); } catch { /* private mode */ }
}

/** The guest's private booking token: from the link (?t=), else the one this device kept. */
export function bookingToken(/** @type {string} */ id) {
  const fromUrl = param('t');
  if (fromUrl) { rememberBooking(id, fromUrl); return fromUrl; }
  try { return localStorage.getItem(`kit-booking-${id}`) || ''; } catch { return ''; }
}

// ---- Timers (waiting room and host dashboard keep themselves up to date) ------------------------------------------

const timers = new Set();

/** Run fn every ms milliseconds while the page is open. */
export function every(/** @type {number} */ ms, /** @type {() => void} */ fn) {
  timers.add(setInterval(fn, ms));
}

/** Run fn once, ms milliseconds from now. */
export function later(/** @type {number} */ ms, /** @type {() => void} */ fn) {
  const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
  timers.add(id);
}

/** Stop them all (the tests call this between pages). */
export function stopTimers() {
  for (const id of timers) { clearInterval(id); clearTimeout(id); }
  timers.clear();
}

/** Why the meeting could not open, and what to do about it. */
export function joinProblem(/** @type {string | undefined} */ code, /** @type {string} */ message) {
  const demo = code === 'demo_unavailable';
  const title = demo ? 'Demo meetings are not available right now'
    : code === 'too_early' ? 'It is a little early'
      : code === 'plan_required' ? 'A Meet Hour plan is needed' : 'The meeting could not open';
  return html`<div class="card" role="alert" style="max-width: 680px">
    <h1 style="font-size: 26px">${title}</h1>
    <p class="muted">${message}</p>
    ${code === 'plan_required' ? html`<p class="muted">The account in <code>.env</code> needs that plan for this kind of meeting (Meet Hour dashboard › Plans). Demo mode works without it.</p>` : null}
    ${demo ? html`<p class="muted">Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in <code>.env</code> (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.</p>` : null}
    <a class="btn ghost" href="/">Back to home</a>
  </div>`;
}
