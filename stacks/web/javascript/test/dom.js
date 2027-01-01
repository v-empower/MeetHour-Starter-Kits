// A small browser for the page tests: loads a page from the kit's server (the real app, in this process) into jsdom and
// runs its script (public/js/pages/<page>.js) with the browser globals the scripts use. The kit API calls go to the
// same server with this browser's cookies (the host cookie), localStorage lasts across pages like a real browser's,
// and the Meet Hour External API is a stand-in that records each meeting it is asked to open.
import { JSDOM } from 'jsdom';
import { stopTimers } from '../public/js/kit.js';
import { fakeFetch } from './helpers.js';

/** @typedef {Awaited<ReturnType<typeof import('./helpers.js').startApp>>} App */

const KEEP = ['window', 'document', 'location', 'history', 'localStorage', 'matchMedia', 'FormData', 'fetch', 'Node', 'HTMLElement'];
const saved = Object.fromEntries(KEEP.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));

/** Put the real globals back (after the page tests). */
export function restoreGlobals() {
  stopTimers();
  for (const [k, d] of Object.entries(saved)) {
    if (d) Object.defineProperty(globalThis, k, d);
    else delete (/** @type {any} */ (globalThis))[k];
  }
}

const setGlobal = (/** @type {string} */ name, /** @type {unknown} */ value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

/** A Storage that lives as long as the browser. */
function storage() {
  const m = new Map();
  return {
    getItem: (/** @type {string} */ k) => (m.has(k) ? m.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {unknown} */ v) => { m.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { m.delete(k); },
    clear: () => m.clear(),
  };
}

/**
 * A browser on the kit.
 * @param {App} app
 * @param {{ scheme?: 'light' | 'dark' }} [o]
 */
export function browser(app, { scheme = 'light' } = {}) {
  /** @type {Map<string, string>} */
  const cookies = new Map();
  const local = storage();
  let inflight = 0;
  /** @type {{ method: string, path: string, body: any }[]} */
  const requests = [];

  const cookieHeader = () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');

  /** fetch for the page scripts: the kit server, same origin, with this browser's cookies. */
  async function pageFetch(/** @type {string | URL} */ input, /** @type {RequestInit} */ init = {}) {
    inflight++;
    try {
      const url = new URL(String(input), 'http://kit.test');
      /** @type {Record<string, string>} */
      const headers = { ...(/** @type {Record<string, string>} */ (init.headers) || {}) };
      if (cookies.size) headers.Cookie = cookieHeader();
      const body = init.body == null ? undefined : String(init.body);
      requests.push({ method: init.method || 'GET', path: url.pathname + url.search, body: body ? JSON.parse(body) : null });
      const r = await app.request(init.method || 'GET', url.pathname + url.search, { raw: body, headers });
      for (const line of String(r.headers.get('set-cookie') || '').split(/,(?=\s*[\w-]+=)/)) {
        const [pair] = line.trim().split(';');
        const i = pair.indexOf('=');
        if (i < 1) continue;
        const [name, value] = [pair.slice(0, i), pair.slice(i + 1)];
        if (value) cookies.set(name, value); else cookies.delete(name);
      }
      return new Response(r.text, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') || 'application/json' } });
    } finally {
      inflight--;
    }
  }

  /** Wait until the page has nothing in flight (its kit API calls answered and drawn). */
  async function settle() {
    for (let quiet = 0, i = 0; quiet < 3 && i < 500; i++) {
      await new Promise((r) => setTimeout(r, 0));
      quiet = inflight === 0 ? quiet + 1 : 0;
    }
  }

  /** @type {JSDOM | null} */
  let dom = null;

  /**
   * Open a page: GET it from the server, run its script, wait until it is drawn. withoutConfig: drop the config the
   * server puts into the page (the script then asks GET /api/kit/config, as a page served from elsewhere would).
   * @param {string} path
   * @param {{ withoutConfig?: boolean }} [o]
   */
  async function open(path, { withoutConfig = false } = {}) {
    stopTimers();
    dom?.window.close();
    const res = await app.request('GET', path, { headers: { Accept: 'text/html', ...(cookies.size ? { Cookie: cookieHeader() } : {}) } });
    const markup = withoutConfig ? res.text.replace(/<script type="application\/json" id="kit-config">.*?<\/script>/s, '') : res.text;
    dom = new JSDOM(markup, { url: `http://kit.test${path}` });
    const w = dom.window;
    /** Where the page sent the browser (location.assign / replace); the test opens it if it wants to. */
    const nav = { to: /** @type {string | null} */ (null) };
    const location = {
      get href() { return w.location.href; },
      get origin() { return w.location.origin; },
      get pathname() { return w.location.pathname; },
      get search() { return w.location.search; },
      assign(/** @type {string} */ url) { nav.to = String(url); },
      replace(/** @type {string} */ url) { nav.to = String(url); },
    };
    /** @type {any[]} */
    const meetings = [];
    /** Stands in for the Meet Hour External API (external_api.min.js): records what the page asked for. */
    class ExternalAPI {
      /** @param {string} domain @param {any} options */
      constructor(domain, options) {
        Object.assign(this, { domain, options, handlers: {}, disposed: false });
        options.parentNode.appendChild(w.document.createElement('iframe'));
        meetings.push(this);
      }
      on(/** @type {string} */ event, /** @type {() => void} */ fn) { /** @type {any} */ (this).handlers[event] = fn; }
      dispose() { /** @type {any} */ (this).disposed = true; }
    }
    /** @type {any} */ (w).MeetHourExternalAPI = ExternalAPI;
    setGlobal('window', w);
    setGlobal('document', w.document);
    setGlobal('location', location);
    setGlobal('history', w.history);
    setGlobal('localStorage', local);
    setGlobal('matchMedia', (/** @type {string} */ q) => ({ matches: q.includes('dark') && scheme === 'dark', media: q }));
    setGlobal('FormData', w.FormData);
    setGlobal('Node', w.Node);
    setGlobal('HTMLElement', w.HTMLElement);
    setGlobal('fetch', pageFetch);

    // The page's own script, as its HTML names it: import { start } from '/js/pages/<page>.js'; start();
    const name = /from '\/js\/pages\/([\w-]+)\.js'/.exec(res.text)?.[1];
    if (name) {
      const page = await import(`../public/js/pages/${name}.js`);
      await page.start();
      await settle();
    }
    const doc = w.document;
    const $ = (/** @type {string} */ s) => doc.querySelector(s);
    const $$ = (/** @type {string} */ s) => [...doc.querySelectorAll(s)];
    const text = (/** @type {string} */ s) => ($(s)?.textContent ?? '').replace(/\s+/g, ' ').trim();
    // One page runs at a time (the scripts share the globals): using a page after another one opened is a test error.
    const live = () => { if (globalThis.document !== doc) throw new Error(`${path} is no longer the open page`); };
    return {
      res, window: w, document: doc, nav, meetings, $, $$, text, script: name,
      /** All the visible text of the page, spaces squeezed. */
      get body() { return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim(); },
      /** Click something (by selector or element) and wait for the page to finish. */
      async click(/** @type {string | Element} */ target) {
        live();
        const el = typeof target === 'string' ? $(target) : target;
        if (!el) throw new Error(`nothing to click: ${target}`);
        /** @type {HTMLElement} */ (el).click();
        await settle();
      },
      /** Send a form (by selector or element) the way pressing its submit button does. */
      async submit(/** @type {string | Element} */ target) {
        live();
        const form = typeof target === 'string' ? $(target) : target;
        if (!form) throw new Error(`no form: ${target}`);
        form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
        await settle();
      },
      /** Type into a field. */
      type(/** @type {string} */ selector, /** @type {string} */ value) {
        live();
        const el = /** @type {HTMLInputElement} */ ($(selector));
        if (!el) throw new Error(`no field: ${selector}`);
        el.value = value;
        el.dispatchEvent(new w.Event('input', { bubbles: true }));
        el.dispatchEvent(new w.Event('change', { bubbles: true }));
      },
    };
  }

  return { open, settle, cookies, requests, localStorage: local, fetch: pageFetch };
}

/** A JWT's payload (no signature check). */
export const claims = (/** @type {string} */ jwt) => JSON.parse(Buffer.from(String(jwt).split('.')[1] ?? '', 'base64url').toString('utf8') || 'null');

/** A JWT shaped like Meet Hour's (context.user.moderator), signed with a stand-in key (not valid on meethour.io). */
export function standInJwt(/** @type {Record<string, unknown>} */ payload) {
  const b64 = (/** @type {unknown} */ o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.stand-in`;
}

/**
 * The demo token service, answering like the portal: a meeting per demo meeting (kept while it is valid, shared by the
 * host and the guests) and a JWT with the role asked for (host: moderator, guest: participant). extra: more fakes.
 */
export function fakeDemoService(/** @type {Record<string, any>} */ extra = {}) {
  let n = 0;
  fakeFetch({
    'starter-kits/demo/token': (/** @type {any} */ body) => {
      const room = body.meeting_id ?? `KitTest${++n}`;
      return {
        success: true, meeting_id: room, passcode: '', domain: 'meethour.io', api_key: null,
        jwt: standInJwt({ context: { user: { name: body.name, moderator: body.role === 'host' } }, room, moderator: body.role === 'host' }),
        starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
      };
    },
    ...extra,
  });
}
