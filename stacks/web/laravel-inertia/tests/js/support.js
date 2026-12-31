// What the tests share: the kit's catalog, the props Laravel gives the pages (the same rules as
// app/Http/Controllers/PageController.php and app/Providers/AppServiceProvider.php), and a fake kit API.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { fill } from '../../resources/js/lib/kit.js';
import { page } from './inertia.js';

export const catalog = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../kit/catalog.json'), 'utf8'));
export const themeKeys = [...catalog.themes.map((t) => t.key), 'my-brand'];
export const useCaseKeys = Object.keys(catalog.useCases);

/** A theme as the server resolves it ("my-brand": the corporate theme with the brand's name). */
export function theme(key) {
  if (key === 'my-brand') return { ...catalog.themes.find((t) => t.key === 'corporate'), key: 'my-brand', name: 'Bright Dental' };
  return catalog.themes.find((t) => t.key === key);
}

export function vars(u) {
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

/** The shared "kit" props for a theme and use case, set as the current page's props. */
export function useKit(themeKey = 'clinic', useCaseKey = 'telehealth', extra = {}) {
  const t = theme(themeKey);
  const u = catalog.useCases[useCaseKey];
  const kit = {
    appName: t.name, mode: 'demo', logo: null, icon: '<span class="feather"></span>', hostLabel: u.hostLabel,
    bookLink: u.pages.includes('book') || u.flow === 'queue', bookLabel: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title, vars(u)),
    whiteLabel: Boolean(u.whiteLabel), vars: vars(u), timezone: 'UTC', year: 2026, ...extra,
  };
  page.props = { kit, title: null };
  return { t, u, kit };
}

/** The products for sale (payment.mode "products"), in the shape of the kit API. */
export function products(u) {
  return u.payment?.mode === 'products' ? u.products.map((p) => ({ id: p.id, name: p.name, description: p.description || '', price: p.price, currency: p.currency || 'USD', imageUrl: '' })) : [];
}

export function shop(u) {
  const list = products(u);
  return list.length ? { products: list, copy: u.copy.shop || {}, pay: u.copy.pay || {}, provider: 'test', icons: { product: '<svg class="feather-gift"></svg>', info: '<svg></svg>' } } : null;
}

export function homeProps(t, u) {
  return {
    theme: t, useCase: u, photo: `/${t.photo}`, cta: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host',
    icons: { features: t.texts.features.map(() => '<svg></svg>'), videoFeatures: t.texts.videofeatures.map(() => '<svg></svg>') }, shop: shop(u),
  };
}

/**
 * A fake kit API: routes is { 'POST /api/kit/bookings': (body, init) => [status, json] | json }. Every call is kept in
 * calls ({ method, path, body, headers }).
 */
export function fakeApi(routes) {
  const calls = [];
  globalThis.fetch = vi.fn(async (path, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, headers: init.headers || {} });
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === method && (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p);
    });
    if (!key) return new Response(JSON.stringify({ error: 'not_found', message: `No fake for ${method} ${path}` }), { status: 404 });
    const out = typeof routes[key] === 'function' ? routes[key](body, init, path) : routes[key];
    const [status, json] = Array.isArray(out) ? out : [200, out];
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return calls;
}

/** A demo join answer (contract › Join). */
export function joinAnswer(extra = {}) {
  return {
    domain: 'meethour.io', meetingId: 'KitTest1', jwt: 'h.e.s', passcode: '', apiKey: '', displayName: 'Jordan', role: 'guest', demo: true,
    expiresAt: '2026-12-30T10:10:00Z', scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js', apiBase: 'https://api.meethour.io',
    conference: { toolbar: ['microphone', 'camera', 'hangup'], config: { prejoinPageEnabled: true }, featureFlags: {} }, joinUrl: 'https://meethour.io/KitTest1', ...extra,
  };
}

/** window.MeetHourExternalAPI that records how it was started. */
export function fakeMeetHour() {
  const started = [];
  window.MeetHourExternalAPI = class {
    constructor(domain, options) {
      started.push({ domain, options });
      options.parentNode.appendChild(document.createElement('iframe'));
      this.handlers = {};
    }
    on(name, fn) { this.handlers[name] = fn; }
    dispose() { this.disposed = true; }
  };
  return started;
}
