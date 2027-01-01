// The pages in a browser (jsdom), for every theme × use case (22 themes + My brand × 18 use cases = 414 kits): each
// page's script draws it from the kit API, and a guest, the host and the silent observer go through the whole flow:
// book, wait (payment step for paid bookings, check-in and admit for admit use cases), join with a participant token,
// the host joins the same meeting as a moderator, the observer with the ghost toolbar, orders in the shop, the host
// dashboard's tabs (orders, webhooks with a signed test event, Meeting settings) and the themed 404.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, fill, theme, useCase, vars } from '../src/kit.js';
import { GHOST_TOOLBAR, products } from '../src/service.js';
import { cleanup, setup, startApp } from './helpers.js';
import { browser, claims, fakeDemoService, restoreGlobals } from './dom.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(async () => { restoreGlobals(); await app.close(); });
beforeEach(() => { setup(); fakeDemoService(); });
afterEach(cleanup);

const THEMES = (() => { setup(); const keys = [...catalog().themes.map((t) => t.key), 'my-brand']; cleanup(); return keys; })();
const USE_CASES = (() => { setup(); const keys = Object.keys(catalog().useCases); cleanup(); return keys; })();
const squeeze = (/** @type {string} */ s) => String(s).replace(/\s+/g, ' ').trim();

describe('every theme × use case in the browser', () => {
  for (const themeKey of THEMES) {
    for (const ucKey of USE_CASES) {
      it(`${themeKey} × ${ucKey}`, async () => {
        process.env.KIT_THEME = themeKey;
        process.env.KIT_USE_CASE = ucKey;
        if (themeKey === 'my-brand') Object.assign(process.env, { KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1f6feb', KIT_BRAND_ACCENT: '#f59e0b' });
        await walkThrough();
      });
    }
  }
});

/** One kit, the whole way through, as a guest, the host and (quality review) the silent observer. */
async function walkThrough() {
  const t = theme();
  const u = useCase();
  const v = vars();
  const f = (/** @type {string} */ s, extra = {}) => fill(s, { ...v, ...extra });
  const pay = u.payment?.mode ?? null;
  const name = t.key === 'my-brand' ? 'Acme Health' : t.name;
  const guest = browser(app);

  // Home: the theme's texts and photo, the use case's call to action and steps, the shop for use cases that sell.
  let page = await guest.open('/');
  assert.equal(page.res.status, 200);
  assert.equal(page.document.title, name);
  assert.equal(page.text('.hero h1'), squeeze(t.texts.text1));
  assert.equal(page.text('.hero .kicker'), squeeze(t.texts.title));
  assert.ok(page.$('.hero').getAttribute('style').includes(`url(/${t.photo})`));
  assert.equal(page.text('.hero .actions .btn'), `${f(u.copy.cta)} →`);
  assert.equal(page.text('.section.surface h2'), squeeze(t.texts.features_title));
  assert.equal(page.$$('.section.surface .card').length, t.texts.features.length);
  assert.equal(page.$$('#how .card h3').map((h) => h.textContent).join('|'), u.copy.steps.map(([s]) => f(s)).join('|'));
  assert.equal(page.text('.band h2'), squeeze(t.texts.video_title));
  assert.ok(page.$$('svg.feather').length >= 7, 'theme icons');
  assert.equal(page.text('.brand-name'), name);
  assert.ok(page.$$('.nav a').some((a) => a.textContent === u.hostLabel && a.getAttribute('href') === '/host'));
  assert.ok(page.text('.demo-ribbon').includes('Demo mode'));
  assert.equal(page.body.includes('Video meetings by Meet Hour'), !u.whiteLabel, 'white-label kits drop the Meet Hour line');
  assert.equal(Boolean(page.$('.shop-section')), pay === 'products');
  if (pay === 'products') {
    assert.equal(page.$$('.product').length, products().products.length);
    assert.ok(page.text('.shop-head').includes(u.copy.pay.test), 'test payments say so');
  }

  // Booking, the use case's way.
  page = await guest.open('/book');
  assert.equal(page.document.title, `Book · ${name}`);
  assert.equal(page.text('.page-head h1'), f(u.flow === 'queue' ? u.copy.cta : u.copy.book.title));
  if (u.flow === 'one_to_one') {
    assert.equal(page.$$('.day').length, 7);
    let slot = page.$('.slot:not([disabled])');
    for (const day of page.$$('.day').slice(1)) { if (slot) break; await page.click(day); slot = page.$('.slot:not([disabled])'); }
    assert.ok(slot, 'a free time this week');
    await page.click(slot);
    assert.equal(slot.getAttribute('aria-pressed'), 'true');
  } else if (u.flow === 'group' || u.flow === 'webinar') {
    assert.ok(page.$$('.session-pick').length > 0, 'the timetable lists sessions');
    assert.equal(page.$('.session-pick').getAttribute('aria-pressed'), 'true', 'the first session with seats is picked');
  } else {
    assert.equal(page.$$('.slot, .session-pick').length, 0);
  }
  page.type('#name', 'Riley Tester');
  page.type('#email', 'riley@example.com');
  await page.submit('#book-form');
  const waitingUrl = page.nav.to ?? '';
  const m = /^\/visit\/([\w-]+)\/waiting\?t=([\w%-]+)$/.exec(waitingUrl);
  assert.ok(m, `booking opens the waiting room (${waitingUrl || page.text('[data-error]')})`);
  const [, bookingId, token] = m;

  // Waiting room: the payment step for paid bookings, check-in for admit use cases.
  page = await guest.open(waitingUrl);
  assert.equal(page.document.title, `Waiting room · ${name}`);
  const heading = page.text('#waiting h1');
  assert.ok(heading && !heading.includes('{'), `the waiting room's heading, filled in (${heading})`);
  assert.ok(page.body.includes(u.copy.demo.booked), 'demo mode says nothing is scheduled ahead');
  assert.equal(Boolean(page.$('[data-pay-step]')), pay === 'booking');
  if (pay === 'booking') {
    assert.ok(page.text('[data-pay-step]').includes(u.copy.pay.test));
    await page.click('[data-pay]');
    assert.ok(!page.$('[data-pay-step]'), 'paid: the step is gone');
    assert.ok(page.text('.kv').includes(u.copy.pay.paid), 'the booking shows as paid');
  }
  const host = browser(app);
  let hostPage;
  if (u.admit) {
    if (page.$('[data-checkin]')) await page.click('[data-checkin]');
    assert.ok(page.$('.pulse'), 'checked in: waiting for the host');
    hostPage = await signIn(host);
    assert.ok(hostPage.$(`[data-admit="${bookingId}"]`), `the host sees the guest waiting (${hostPage.text('[data-lists]')})`);
    await hostPage.click(`[data-admit="${bookingId}"]`);
    page = await guest.open(waitingUrl);
    assert.equal(page.nav.to, `/visit/${bookingId}?t=${token}`, 'admitted: the waiting room opens the meeting');
  } else {
    await page.click('[data-join]');
    assert.equal(page.nav.to, `/visit/${bookingId}?t=${token}`);
  }

  // The guest's meeting: a participant token, the kit's toolbar in configOverwrite.toolbarButtons.
  page = await guest.open(`/visit/${bookingId}?t=${token}`);
  assert.equal(page.meetings.length, 1, `the meeting opens (${page.text('#visit')})`);
  const guestJoin = page.meetings[0];
  assert.equal(page.text('.meeting-bar h1'), f(u.copy.visit.title));
  assert.equal(claims(guestJoin.options.jwt).context.user.moderator, false, 'the guest is a participant');
  assert.deepEqual(guestJoin.options.configOverwrite.toolbarButtons, guestJoin.options.interfaceConfigOverwrite.TOOLBAR_BUTTONS);
  assert.ok(guestJoin.options.configOverwrite.toolbarButtons.length > 0);
  assert.equal(guestJoin.domain, 'meethour.io');
  // Use cases that sell: the shop under the meeting; an order is paid at once (test payments).
  assert.equal(Boolean(page.$('.shop-panel')), pay === 'products');
  if (pay === 'products') {
    page.type('#shop-name', 'Riley Tester');
    page.type('#shop-email', 'riley@example.com');
    await page.click('[data-buy]');
    assert.ok(page.text('[data-shop-status]').includes(f(u.copy.shop.ordered)), 'the order is paid');
    assert.ok(page.text('.order-row').includes(u.copy.pay.paid));
  }

  // Host dashboard: tabs, the booking, orders, webhooks (a signed test event), Meeting settings.
  hostPage = await signIn(host);
  assert.equal(hostPage.document.title, `Host dashboard · ${name}`);
  assert.equal(hostPage.text('.page-head h1'), f(u.copy.host.title));
  assert.equal(Boolean(hostPage.$('.badge.plan')), u.plan === 'webinar');
  const tabs = hostPage.$$('[data-tab]').map((b) => /** @type {HTMLElement} */ (b).dataset.tab);
  assert.deepEqual(tabs, ['today', 'settings', ...(pay === 'products' ? ['orders'] : []), 'webhooks', 'contacts', 'recordings']);
  assert.ok(hostPage.text('[data-lists]').includes('Riley Tester'), 'the host sees the booking');
  if (pay === 'booking') assert.ok(hostPage.$$('.badge.live').some((b) => b.textContent?.startsWith(u.copy.pay.paid)), 'paid bookings show as paid');
  assert.equal(hostPage.$$('[data-observe]').length > 0, Boolean(u.observer));
  if (pay === 'products') {
    await hostPage.click('[data-tab="orders"]');
    assert.ok(hostPage.text('[data-orders]').includes('Riley Tester'), 'the host sees the order');
  }
  await hostPage.click('[data-tab="webhooks"]');
  await hostPage.click('[data-webhook-test]');
  assert.ok(hostPage.text('[data-alerts]').includes('signature checked'));
  assert.ok(hostPage.$$('[data-events] .mono').some((e) => e.textContent === 'test'), 'the signed test event is listed');
  await hostPage.click('[data-tab="settings"]');
  assert.ok(hostPage.$$('[data-button]').length > 40, 'the toolbar buttons');

  // The host joins the guest's meeting as a moderator.
  const sessionId = await sessionOf(host, bookingId);
  hostPage = await host.open(`/host/session/${sessionId}`);
  assert.equal(hostPage.meetings.length, 1, `the host's meeting opens (${hostPage.text('#visit')})`);
  const hostJoin = hostPage.meetings[0];
  assert.equal(claims(hostJoin.options.jwt).context.user.moderator, true, 'the host is a moderator');
  assert.equal(hostJoin.options.roomName, guestJoin.options.roomName, 'host and guest join the same meeting');
  assert.equal(hostPage.text('.meeting-bar h1'), `${u.hostLabel} view`);

  // Observe silently (quality review): the ghost toolbar; demo mode says the observer is seen. Elsewhere: 404.
  const observe = await host.open(`/host/session/${sessionId}/observe`);
  if (u.observer) {
    assert.equal(observe.meetings.length, 1);
    assert.deepEqual(observe.meetings[0].options.configOverwrite.toolbarButtons, GHOST_TOOLBAR);
    assert.equal(claims(observe.meetings[0].options.jwt).context.user.moderator, false, 'demo: a visible guest');
    assert.ok(observe.body.includes(u.copy.observer.visible));
    assert.equal(observe.text('.observer-head h1'), u.copy.observer.title);
  } else {
    assert.equal(observe.res.status, 404);
    assert.ok(observe.body.includes('This page could not be found'));
  }

  // No host token without the host code: a guest's browser is sent to the sign-in.
  const stranger = await guest.open(`/host/session/${sessionId}`);
  assert.equal(stranger.meetings.length, 0);
  assert.equal(stranger.nav.to, '/host');

  // Unknown pages: the themed 404.
  const missing = await guest.open('/no/such/page');
  assert.equal(missing.res.status, 404);
  assert.equal(missing.text('.brand-name'), name);
  assert.equal(missing.document.title, `Not found · ${name}`);
}

/** The host dashboard, signed in with the demo host code (filled in by the page in demo mode) when not yet. */
async function signIn(/** @type {ReturnType<typeof browser>} */ b) {
  const page = await b.open('/host');
  if (page.$('[data-login]')) {
    assert.equal(/** @type {HTMLInputElement} */ (page.$('#code')).value, 'demo', 'demo mode fills in the host code');
    await page.submit('[data-login]');
  }
  assert.ok(page.$('.tabs'), `signed in (${page.text('[data-login-error]')})`);
  assert.ok(b.cookies.has('kit_host'), 'an httpOnly host cookie, not a token in the page');
  return page;
}

/** The session of a booking, as the host's browser sees it. */
async function sessionOf(/** @type {ReturnType<typeof browser>} */ b, /** @type {string} */ bookingId) {
  const overview = await (await b.fetch('/api/kit/host/overview')).json();
  const found = [...overview.waiting, ...overview.upcoming.flatMap((/** @type {any} */ x) => x.bookings.map((/** @type {any} */ booking) => ({ booking, session: x.session })))]
    .find((/** @type {any} */ x) => x.booking.id === bookingId);
  assert.ok(found, 'the booking is on the host dashboard');
  return found.session.id;
}

