// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 kits. For each one the pages run in
// jsdom with their jQuery against the app, the way a visitor uses them: the home page (theme texts and photo, the use
// case's words; the shop buys a product where the use case sells), booking the use case's way, the waiting room (payment
// step, check-in), the host dashboard (sign in with the host code, admit, orders, a signed test webhook, Meeting
// settings), the guest's meeting (a participant token, the toolbar in configOverwrite.toolbarButtons), the host's
// meeting (a moderator token in the same meeting), the silent observer (quality review) and the themed 404.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { appName, catalog, fill, theme, useCase } from '../src/kit.js';
import * as kit from '../src/service.js';
import * as look from '../src/conference.js';
import { load } from '../src/store.js';
import { cleanup, fakeDemoRoles, setup, startApp } from './helpers.js';
import { CookieJar, closePages, moderator, openPage } from './dom.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(() => { closePages(); cleanup(); });

const keys = (() => {
  setup();
  const out = { themes: [...catalog().themes.map((t) => t.key), 'my-brand'], useCases: Object.keys(catalog().useCases) };
  cleanup();
  return out;
})();
const BRAND = { KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b' };
const GUEST = { name: 'Robin Vale', email: 'robin.vale@example.com' };

/** One kit: every page, used like a visitor and a host would. */
async function checkKit(/** @type {string} */ themeKey, /** @type {string} */ useCaseKey) {
  Object.assign(process.env, { KIT_THEME: themeKey, KIT_USE_CASE: useCaseKey }, themeKey === 'my-brand' ? BRAND : {});
  rmSync(String(process.env.KIT_STORE_PATH), { force: true });
  const t = theme();
  const u = useCase();
  const what = `${themeKey} × ${useCaseKey}`;
  const pay = kit.payments();
  const sells = pay?.mode === 'products';
  const paid = pay?.mode === 'booking';
  const host = new CookieJar(); // the host's browser
  const guest = new CookieJar(); // the guest's browser
  const bookingOf = (/** @type {string} */ id) => /** @type {import('../src/store.js').Booking} */ (load().bookings.find((b) => b.id === id));

  // ---- Home
  let p = await openPage(app, '/', { jar: guest });
  await p.until(() => p.$('.hero h1').length && (!sells || p.$('[data-buy]').length), 'the home page');
  assert.equal(p.document.title, appName(), what);
  assert.equal(p.text('.header .brand-name'), appName(), what);
  assert.equal(p.$('.header .brand').attr('aria-label'), `${appName()}, home`, what);
  assert.equal(p.$('.header .brand-mark svg').length, 1, what);
  assert.equal(p.text('.hero .kicker'), t.texts.title, what);
  assert.equal(p.text('.hero h1'), t.texts.text1, what);
  assert.equal(p.text('.hero .wrap > p'), t.texts.text2, what);
  assert.ok(String(p.$('.hero').attr('style')).includes(`/${t.photo}`), what);
  const cta = u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host';
  assert.deepEqual([p.text('.hero .actions .btn'), p.$('.hero .actions .btn').attr('href')], [`${fill(u.copy.cta)} →`, cta], what);
  assert.equal(p.text('.section.surface h2'), t.texts.features_title, what);
  assert.equal(p.$('.section.surface .card').length, t.texts.features.length, what);
  assert.equal(p.$('.section.surface .card .ico svg').length, t.texts.features.length, what);
  assert.deepEqual(p.list('#how .card h3', (e) => e.textContent), u.copy.steps.map(([s]) => fill(s)), what);
  assert.equal(p.text('.band h2'), t.texts.video_title, what);
  assert.equal(p.text('.band .cta-row p'), t.summary, what);
  assert.equal(p.text('[data-host-link]'), u.hostLabel, what);
  assert.equal(p.$('[data-book-link]').length, u.pages.includes('book') || u.flow === 'queue' ? 1 : 0, what);
  assert.equal(p.text('.footer').includes('Video meetings by Meet Hour'), !u.whiteLabel, what);
  assert.ok(p.text('.footer').includes(`${appName()} · Demo mode`), what);
  assert.equal(p.$('[data-shop]').length, sells ? 1 : 0, what);
  let orderId = '';
  if (sells) {
    const products = kit.products().products;
    assert.equal(p.$('[data-product]').length, products.length, what);
    assert.equal(p.text('.shop-head .pay-note'), u.copy.pay?.test, what);
    p.type('#shop-name', GUEST.name);
    p.type('#shop-email', GUEST.email);
    p.$('[data-qty]').first().val('2');
    p.click('[data-buy]');
    await p.until(() => p.$('.order-row').length, 'the order');
    assert.equal(p.text('.order-row .badge'), u.copy.pay?.paid, what);
    const order = /** @type {import('../src/store.js').Order} */ (load().orders.find((o) => o.buyerEmail === GUEST.email));
    assert.deepEqual([order.productId, order.quantity, order.amount, order.status, order.buyerEmail], [products[0].id, 2, products[0].price * 2, 'paid', GUEST.email], what);
    orderId = order.id;
  }
  p.close();

  // ---- Booking, the use case's way
  p = await openPage(app, '/book', { jar: guest });
  await p.until(() => p.$('#book-form').length, 'the booking form');
  assert.equal(p.text('.page-head h1'), fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title), what);
  assert.equal(p.$('[data-days]').length, u.flow === 'one_to_one' ? 1 : 0, what);
  assert.equal(p.$('[data-sessions]').length, u.flow === 'group' || u.flow === 'webinar' ? 1 : 0, what);
  if (u.flow === 'one_to_one') {
    const days = p.$('[data-day]').toArray();
    let picked = false;
    for (let i = 0; i < days.length && !picked; i++) {
      if (i > 0) p.click(days[i]);
      await p.until(() => p.text('[data-slots]') !== 'Loading…', 'free times');
      const free = p.$('[data-slots] .slot:not([disabled])');
      if (free.length) { p.click(free[0]); picked = true; }
    }
    assert.ok(picked, `${what}: a free time`);
  } else if (u.flow !== 'queue') {
    await p.until(() => p.$('.session-pick').length, 'the sessions');
    assert.equal(p.$('.session-pick[aria-pressed="true"]').length, 1, what);
  }
  p.type('#name', GUEST.name);
  p.type('#email', GUEST.email);
  p.click('#book-form button[type="submit"]');
  await p.until(() => p.navigations.length, 'the booking');
  const m = /^\/visit\/([\w-]+)\/waiting\?t=(.+)$/.exec(p.navigations[0]);
  assert.ok(m, `${what}: ${p.navigations[0]}`);
  const bookingId = m[1];
  const token = decodeURIComponent(m[2]);
  const booked = bookingOf(bookingId);
  const session = /** @type {import('../src/store.js').Session} */ (load().sessions.find((s) => s.id === booked.sessionId));
  assert.equal(booked.paymentStatus, paid ? 'unpaid' : 'none', what);
  p.close();

  // ---- Waiting room: payment step, check-in, join
  p = await openPage(app, `/visit/${bookingId}/waiting?t=${encodeURIComponent(token)}`, { jar: guest });
  await p.until(() => p.$('#waiting .layout-2').length, 'the waiting room');
  assert.equal(p.text('#waiting aside h2'), session.title, what);
  assert.equal(p.text('#waiting section.card > p.pay-note'), u.copy.demo?.booked, what);
  assert.equal(p.$('[data-pay-step]').length, paid ? 1 : 0, what);
  if (paid) {
    assert.equal(p.text('[data-pay-step] .pay-what strong'), u.copy.pay?.title, what);
    const amount = new Intl.NumberFormat(undefined, { style: 'currency', currency: pay.currency }).format(Number(pay.price) / 100);
    assert.equal(p.text('[data-pay-step] .pay-what .muted'), `${pay.label} · ${amount}`, what);
    assert.equal(p.text('[data-pay-step] .pay-note'), u.copy.pay?.test, what);
    p.click('[data-pay]');
    await p.until(() => p.$('#waiting aside .badge.live').length, 'the paid booking');
    assert.equal(bookingOf(bookingId).paymentStatus, 'paid', what);
  }
  if (u.admit && u.flow !== 'queue') {
    p.click('[data-checkin]');
    await p.until(() => p.$('#waiting .pulse').length, 'the check-in');
  }
  if (u.admit) assert.equal(bookingOf(bookingId).status, 'waiting', what);
  else {
    p.click('[data-join]');
    assert.deepEqual(p.navigations, [`/visit/${bookingId}?t=${encodeURIComponent(token)}`], what);
  }
  p.close();

  // ---- Host dashboard: sign in with the host code, admit, orders, a test webhook, Meeting settings
  p = await openPage(app, '/host', { jar: host });
  await p.until(() => p.$('#host #code').length, 'the host sign-in');
  assert.equal(p.$('#code').val(), 'demo', what);
  p.click('#host form button[type="submit"]');
  await p.until(() => p.$('#host .page-head h1').length, 'the dashboard');
  assert.equal(p.text('#host .page-head h1'), fill(u.copy.host.title), what);
  assert.equal(p.$('.badge.plan').length, u.plan === 'webinar' ? 1 : 0, what);
  assert.deepEqual(p.list('[data-tab]', (e) => e.getAttribute('data-tab')),
    ['today', 'settings', ...(sells ? ['orders'] : []), 'webhooks', 'contacts', 'recordings'], what);
  assert.ok(p.text('#host [data-panel]').includes(GUEST.name), what);
  assert.equal(p.$('[data-observe]').length > 0, Boolean(u.observer), what);
  if (paid) assert.ok(p.$('[data-panel] .badge.live').length, what);
  if (u.admit) {
    p.click(`[data-admit="${bookingId}"]`);
    await p.until(() => bookingOf(bookingId).status === 'admitted', 'the admitted guest');
  }
  if (sells) {
    p.click('[data-tab="orders"]');
    await p.until(() => p.$(`[data-order="${orderId}"]`).length, 'the order in Orders');
  }
  p.click('[data-tab="webhooks"]');
  p.click('[data-webhook-test]');
  await p.until(() => p.$('[data-event="test"]').length, 'the signed test webhook');
  p.click('[data-tab="settings"]');
  await p.until(() => p.$('.chips input[type="checkbox"]').length, 'Meeting settings');
  assert.equal(p.$('.chips input:checked').length, look.settings().toolbar.length, what);
  p.close();

  // ---- The guest's meeting: a participant
  p = await openPage(app, `/visit/${bookingId}?t=${encodeURIComponent(token)}`, { jar: guest });
  await p.until(() => p.meetings.length, 'the guest meeting');
  const join = look.forJoin();
  const g = p.meetings[0].options;
  assert.equal(moderator(g.jwt), false, what);
  assert.deepEqual(g.configOverwrite, { disableInviteFunctions: true, ...join.config, toolbarButtons: join.toolbar }, what);
  assert.deepEqual(g.interfaceConfigOverwrite.TOOLBAR_BUTTONS, join.toolbar, what);
  assert.equal(p.text('.meeting-bar h1'), fill(u.copy.visit.title), what);
  assert.equal(p.$('.shop-panel[data-shop]').length, sells ? 1 : 0, what);
  assert.equal(bookingOf(bookingId).status, 'joined', what);
  p.close();

  // ---- The host's meeting: a moderator, same meeting
  p = await openPage(app, `/host/session/${session.id}`, { jar: host });
  await p.until(() => p.meetings.length, 'the host meeting');
  assert.equal(moderator(p.meetings[0].options.jwt), true, what);
  assert.equal(p.meetings[0].options.roomName, g.roomName, what);
  assert.equal(p.text('.meeting-bar h1'), `${u.hostLabel} view`, what);
  p.close();

  // ---- The silent observer (quality review): the read-only ghost toolbar; a visible guest in demo mode
  p = await openPage(app, `/host/session/${session.id}/observe`, { jar: host });
  if (u.observer) {
    await p.until(() => p.meetings.length, 'the observer meeting');
    const o = p.meetings[0].options;
    assert.deepEqual([o.configOverwrite.toolbarButtons, moderator(o.jwt), o.roomName], [kit.GHOST_TOOLBAR, false, g.roomName], what);
    assert.equal(p.text('.observer-head h1'), u.copy.observer?.title, what);
    assert.equal(p.text('.alert[role="status"]'), u.copy.observer?.visible, what);
  } else {
    assert.equal(p.status, 404, what);
  }
  p.close();

  // ---- Unknown address
  p = await openPage(app, '/nowhere', { jar: guest });
  await p.ready();
  assert.equal(p.status, 404, what);
  assert.equal(p.text('.header .brand-name'), appName(), what);
  assert.equal(p.text('main h1'), 'This page could not be found', what);
  p.close();
}

describe('every theme × every use case, in the browser', () => {
  it('has 23 themes and 18 use cases', () => {
    assert.equal(keys.themes.length, 23);
    assert.equal(keys.useCases.length, 18);
  });

  for (const themeKey of keys.themes) {
    it(`${themeKey} with all ${keys.useCases.length} use cases`, async () => {
      fakeDemoRoles();
      for (const useCaseKey of keys.useCases) await checkKit(themeKey, useCaseKey);
    });
  }
});
