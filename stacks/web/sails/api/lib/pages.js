// What the pages need besides their own data: the page frame (views/layouts/layout.ejs: brand, links, theme colours in
// light and dark, footer), the payment step of paid bookings and the shop of use cases that sell. PageController passes
// it to res.view(); assets/js/*.js read each page's data from the #kit-data JSON.
const { statSync } = require('node:fs');
const { join } = require('node:path');
const { appName, env, fill, mode, root, theme, useCase, vars } = require('./kit');
const { paidBookings, payments, products } = require('./service');
const { themeCss } = require('./theme');
const { icon } = require('./icon');
const { formatMoney } = require('./money');

const HTML = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });

/** How <%= %> escapes in the views: like React does (&#x27; and &quot;), so page text matches the other kit stacks. */
function escapeHtml(/** @type {unknown} */ s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]);
}

/** Root-relative URL of a file in assets/, with its modification time so browsers fetch a changed file again. */
function asset(/** @type {string} */ path) {
  try {
    return `/${path}?v=${Math.floor(statSync(join(root, 'assets', path)).mtimeMs / 1000)}`;
  } catch {
    return `/${path}`;
  }
}

/** JSON for a <script type="application/json"> element: nothing in it can end the element. */
function scriptJson(/** @type {unknown} */ value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** The page frame's values and the helpers the views use. */
function frame() {
  const t = theme();
  const u = useCase();
  return {
    appName: appName(), kitTheme: t, kitUseCase: u, mode: mode(), themeCss: themeCss(t),
    description: t.texts?.text2 || t.summary,
    bookLink: u.pages.includes('book') || u.flow === 'queue',
    bookLabel: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
    // White-label kits name no video provider on their own pages.
    meetHourCredit: !u.whiteLabel,
    year: new Date().getFullYear(),
    asset, icon, fill, scriptJson, formatMoney,
  };
}

/** What the waiting room and the meeting page need for the payment step (paid bookings). */
function payPage() {
  const u = useCase();
  return paidBookings()
    ? { pay: u.copy.pay ?? {}, payments: payments(), icons: { pay: icon('credit-card', 22) } }
    : { pay: null, payments: null };
}

/** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
function shop() {
  const list = products().products;
  if (!list.length) return null;
  const u = useCase();
  return { products: list, copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: payments()?.provider ?? 'test', vars: vars() };
}

/** The host dashboard's data for assets/js/host.js. */
function hostPage() {
  const u = useCase();
  const c = theme().colors;
  const plan = String(u.plan || 'developer');
  return {
    title: fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: vars(), timezone: env.timezone,
    hint: mode() === 'demo' ? env.hostCode : null, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: mode() === 'live',
    colors: { primary: c.primary, dark: c.dark, accent: c.accent },
    // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
    plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
    paidBookings: paidBookings(), pay: u.copy.pay ?? null, payProvider: payments() ? payments()?.provider : null,
    shop: products().products.length ? u.copy.shop ?? null : null,
    observer: u.observer ? u.copy.observer ?? null : null,
    // Live mode: sessions whose Meet Hour meeting is scheduled say so.
    scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
  };
}

module.exports = { escapeHtml, asset, scriptJson, frame, payPage, shop, hostPage };
