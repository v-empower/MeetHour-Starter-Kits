// Pages in jsdom: fetch a page from the app, run its <script> elements in order (jQuery, the icons, public/js/kit.js,
// the page's own scripts) the way a browser does, and let jQuery call the kit API on the running app over HTTP (same
// origin, with a cookie jar, so the host sign-in cookie works like in a browser). The Meet Hour External API is a
// stand-in that records what the page asks for; moving to another page is recorded instead of followed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { CookieJar, JSDOM, VirtualConsole } from 'jsdom';
import { root } from '../src/kit.js';

/** Pages still open (closed after each test, so their timers stop even when a check failed). */
const pages = new Set();

export function closePages() {
  for (const w of pages) w.close();
  pages.clear();
}

/** @type {Map<string, Script>} compiled once, run in every page */
const compiled = new Map();

function script(/** @type {string} */ src) {
  let s = compiled.get(src);
  if (!s) {
    s = new Script(readFileSync(join(root, 'public', src.replace(/^\/+/, '').split('?')[0]), 'utf8'), { filename: src });
    compiled.set(src, s);
  }
  return s;
}

export { CookieJar };

/**
 * @typedef {{ domain: string, options: Record<string, any>, disposed?: boolean, listeners: Record<string, Function> }} Meeting
 * @typedef {Awaited<ReturnType<typeof openPage>>} Page
 */

/**
 * Open a page of the app in jsdom and run its scripts.
 * @param {{ base: string, request: Function }} app
 * @param {string} path
 * @param {{ jar?: CookieJar, dark?: boolean, storage?: Record<string, string> }} [o]
 */
export async function openPage(app, path, o = {}) {
  const jar = o.jar ?? new CookieJar();
  const res = await app.request('GET', path, { headers: { Accept: 'text/html', Cookie: jar.getCookieStringSync(app.base) } });
  /** @type {string[]} */
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(String(e?.message ?? e)));
  virtualConsole.on('error', (...args) => errors.push(args.map(String).join(' ')));
  const dom = new JSDOM(res.text, { url: app.base + path, runScripts: 'outside-only', pretendToBeVisual: true, cookieJar: jar, virtualConsole });
  const window = /** @type {any} */ (dom.window);
  pages.add(window);
  /** @type {string[]} */
  const navigations = [];
  /** @type {Meeting[]} */
  const meetings = [];
  for (const [k, v] of Object.entries(o.storage ?? {})) window.localStorage.setItem(k, v);
  window.matchMedia = (/** @type {string} */ q) => ({ matches: Boolean(o.dark) && q.includes('dark'), media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } });
  window.MeetHourExternalAPI = class {
    /** @param {string} domain @param {Record<string, any>} options */
    constructor(domain, options) {
      /** @type {Meeting} */
      // Plain objects of this realm (the page's objects have its own Object prototype); parentNode is the page's element.
      this.meeting = { domain, options: JSON.parse(JSON.stringify(options, (k, v) => (k === 'parentNode' ? undefined : v))), listeners: {} };
      meetings.push(this.meeting);
    }
    on(/** @type {string} */ event, /** @type {Function} */ fn) { this.meeting.listeners[event] = fn; }
    dispose() { this.meeting.disposed = true; }
  };

  const context = dom.getInternalVMContext();
  for (const el of window.document.querySelectorAll('script')) {
    const src = el.getAttribute('src');
    if (src) script(src).runInContext(context);
    else new Script(el.textContent ?? '').runInContext(context);
    if (src === '/js/kit.js') {
      window.Kit.go = (/** @type {string} */ url) => { navigations.push(url); };
      window.Kit.replace = (/** @type {string} */ url) => { navigations.push(url); };
    }
  }

  const $ = window.jQuery;
  /** Wait until fn() is true (the page's kit API calls answer asynchronously). */
  const until = async (/** @type {() => unknown} */ fn, /** @type {string} */ what, timeout = 15_000) => {
    const end = Date.now() + timeout;
    for (;;) {
      let ok = false;
      try { ok = Boolean(fn()); } catch { /* not there yet */ }
      if (ok) return;
      if (errors.length) throw new Error(`${path}: ${errors.join('; ')}`);
      if (Date.now() > end) throw new Error(`${path}: timed out waiting for ${what}\n${window.document.querySelector('main')?.innerHTML.slice(0, 1500)}`);
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  /** The attribute, text ... of every match, as an array of this realm: list('[data-tab]', (e) => e.getAttribute('data-tab')). */
  const list = (/** @type {string} */ selector, /** @type {(e: Element) => unknown} */ fn) => Array.from(window.document.querySelectorAll(selector), fn);
  /** Trimmed text of the first match. */
  const text = (/** @type {string} */ selector) => String($(selector).first().text()).replace(/\s+/g, ' ').trim();
  /** Click like a person: the element's own click(), so a submit button submits its form. */
  const click = (/** @type {string | Element} */ target) => {
    const node = typeof target === 'string' ? window.document.querySelector(target) : target;
    if (!node) throw new Error(`${path}: nothing to click at ${target}`);
    node.click();
  };
  /** Type into a field (and tell jQuery handlers about it). */
  const type = (/** @type {string} */ selector, /** @type {string} */ value) => { $(selector).val(value).trigger('input').trigger('change'); };
  const ready = () => until(() => window.Kit && $('.header .brand-name').text() !== '', 'the config and the page frame');

  return {
    dom, window, document: window.document, $, status: res.status, html: res.text, navigations, meetings, errors, jar, until, list, text, click, type, ready,
    close: () => { pages.delete(window); window.close(); },
  };
}

/** The moderator claim of a JWT. */
export function moderator(/** @type {string} */ jwt) {
  try { return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'))?.context?.user?.moderator; } catch { return undefined; }
}
