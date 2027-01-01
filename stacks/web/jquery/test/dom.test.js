// What the jQuery pages do beyond the happy path (test/matrix.test.js walks that for every theme × use case): the light /
// dark switch, the brand logo, text that stays text, Stripe Checkout, live mode, the host's sign-in, tabs and Meeting
// settings, the payment step on the meeting page, meetings that end or cannot start, and the shop's checks.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fill, useCase } from '../src/kit.js';
import * as kit from '../src/service.js';
import * as look from '../src/conference.js';
import { load } from '../src/store.js';
import { cleanup, fakeDemoRoles, fakeFetch, fakeJwt, fakeLive, firstFreeSlot, liveMode, respond, setup, startApp } from './helpers.js';
import { CookieJar, closePages, moderator, openPage } from './dom.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(() => { setup(); fakeDemoRoles(); });
afterEach(() => { closePages(); cleanup(); });

const GUEST = { name: 'Robin Vale', email: 'robin.vale@example.com' };

/** A booking made the use case's way (as the booking page sends it). */
async function book(/** @type {Record<string, string>} */ extra = {}) {
  const flow = kit.sessionKind();
  const body = flow === 'slot' ? { ...GUEST, startsAt: firstFreeSlot(kit) } : flow === 'queue' ? GUEST : { ...GUEST, sessionId: kit.sessions().sessions[0].id };
  return kit.createBooking({ ...body, ...extra });
}

const bookingOf = (/** @type {string} */ id) => /** @type {any} */ (load().bookings.find((b) => b.id === id));

/** A browser signed in as the host. */
async function hostJar() {
  const jar = new CookieJar();
  jar.setCookieSync(`kit_host=${kit.hostCookieValue()}`, app.base);
  return jar;
}

/** Stripe's answers: a new Checkout Session. */
const stripeAnswers = {
  'api.stripe.com/v1/checkout/sessions': (/** @type {any} */ _b, /** @type {string} */ url, /** @type {string} */ method) => (method === 'POST'
    ? { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', payment_status: 'unpaid' }
    : { id: url.split('/').pop(), payment_status: 'unpaid' }),
};

describe('the page frame', () => {
  it('switches light and dark, keeps the choice on this device, and starts from the system setting', async () => {
    let p = await openPage(app, '/book');
    await p.ready();
    const toggle = p.$('[data-theme-toggle]');
    assert.deepEqual([toggle.attr('aria-label'), toggle.text()], ['Use dark mode', '☾']);
    p.click('[data-theme-toggle]');
    assert.deepEqual([p.document.documentElement.dataset.scheme, p.window.localStorage.getItem('kit-scheme'), toggle.attr('aria-label'), toggle.text()], ['dark', 'dark', 'Use light mode', '☀']);
    p.click('[data-theme-toggle]');
    assert.equal(p.document.documentElement.dataset.scheme, 'light');
    p.close();
    p = await openPage(app, '/', { dark: true });
    await p.ready();
    assert.equal(p.$('[data-theme-toggle]').attr('aria-label'), 'Use light mode');
    p.close();
    // The choice kept on this device wins before any script runs (the boot script in the head).
    p = await openPage(app, '/', { storage: { 'kit-scheme': 'dark' } });
    assert.equal(p.document.documentElement.dataset.scheme, 'dark');
  });

  it('shows the brand logo of My brand kits, and the theme icon otherwise', async () => {
    let p = await openPage(app, '/');
    await p.ready();
    assert.ok(p.$('.brand-mark svg').hasClass('feather-heart'));
    p.close();
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_LOGO_URL: 'https://example.com/bright.svg' });
    p = await openPage(app, '/');
    await p.ready();
    assert.deepEqual([p.$('.brand-mark img').attr('src'), p.text('.brand-name'), p.document.title], ['https://example.com/bright.svg', 'Bright Dental', 'Bright Dental']);
  });

  it('puts names and texts in as text, never as HTML', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: '<img src=x onerror=alert(1)>' });
    await book({ name: '<b>Bold</b> <script>x()</script>' });
    const p = await openPage(app, '/host', { jar: await hostJar() });
    await p.until(() => p.$('#host .page-head').length, 'the dashboard');
    assert.equal(p.text('.brand-name'), '<img src=x onerror=alert(1)>');
    assert.equal(p.$('.header img, main b, main script').length, 0);
    assert.ok(p.text('[data-panel]').includes('<b>Bold</b> <script>x()</script>'));
  });

  it('says so when the kit settings cannot be loaded', async () => {
    const p = await openPage(app, '/book');
    // Before the page starts: its GET /api/kit/config goes nowhere.
    p.$.ajaxPrefilter((/** @type {any} */ o) => { if (o.url === '/api/kit/config') o.url = '/api/kit/nowhere'; });
    await p.until(() => p.$('#main .alert.error').length, 'the error');
    assert.equal(p.text('#main .alert.error'), 'The kit could not load its settings: No such kit API route.');
  });
});

describe('payments', () => {
  it('sends the guest to Stripe Checkout from the payment step, without the test-payment note', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    fakeFetch(stripeAnswers);
    const { booking, guestToken } = await book();
    const p = await openPage(app, `/visit/${booking.id}/waiting?t=${guestToken}`);
    await p.until(() => p.$('[data-pay]').length, 'the payment step');
    assert.equal(p.$('[data-pay-step] .pay-note').length, 0);
    p.click('[data-pay]');
    await p.until(() => p.navigations.length, 'Stripe Checkout');
    assert.deepEqual(p.navigations, ['https://checkout.stripe.com/c/pay/cs_test_1']);
    assert.equal(bookingOf(booking.id).paymentStatus, 'unpaid');
  });

  it('shows the payment step on the meeting page of an unpaid booking, then opens the meeting', async () => {
    process.env.KIT_USE_CASE = 'marketplace';
    const { booking, guestToken } = await book();
    const p = await openPage(app, `/visit/${booking.id}?t=${guestToken}`);
    await p.until(() => p.$('.pay-card [data-pay]').length, 'the payment step');
    assert.equal(p.meetings.length, 0);
    p.click('[data-pay]');
    await p.until(() => p.meetings.length, 'the meeting');
    assert.equal(bookingOf(booking.id).paymentStatus, 'paid');
    assert.equal(moderator(p.meetings[0].options.jwt), false);
  });

  it('sends buyers to Stripe Checkout from the shop, and checks the buyer details first', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    fakeFetch(stripeAnswers);
    const p = await openPage(app, '/');
    await p.until(() => p.$('[data-buy]').length, 'the products');
    assert.equal(p.$('.shop-head .pay-note').length, 0);
    p.click('[data-buy]');
    assert.equal(p.text('[data-shop-status] .alert.error'), 'Please enter your name.');
    assert.equal(p.document.activeElement?.id, 'shop-name');
    p.type('#shop-name', GUEST.name);
    p.click('[data-buy]');
    assert.equal(p.text('[data-shop-status] .alert.error'), 'Please enter your e-mail address.');
    p.type('#shop-email', GUEST.email);
    p.click('[data-buy]');
    await p.until(() => p.navigations.length, 'Stripe Checkout');
    assert.deepEqual(p.navigations, ['https://checkout.stripe.com/c/pay/cs_test_1']);
    assert.equal(load().orders.find((o) => o.buyerEmail === GUEST.email)?.status, 'unpaid');
    assert.ok(JSON.parse(p.window.localStorage.getItem('kit-orders'))[0].token);
  });

  it('lists this device\'s orders after the buyer comes back (?checkout=order)', async () => {
    process.env.KIT_USE_CASE = 'fundraising';
    const product = kit.products().products[0];
    const { order, orderToken } = await kit.createOrder({ productId: product.id, quantity: 3, ...GUEST }, app.base);
    const p = await openPage(app, '/?checkout=order', { storage: { 'kit-orders': JSON.stringify([{ id: order.id, token: orderToken }]) } });
    await p.until(() => p.$('.order-row').length, 'the orders');
    assert.equal(p.text('.order-row .who span'), `${product.name} × 3`);
    assert.equal(p.text('.order-row .badge'), useCase().copy.pay?.paid);
    assert.equal(p.text('[data-shop-status] .alert[role="status"]'), fill(useCase().copy.shop?.ordered));
  });
});

describe('the host dashboard', () => {
  it('asks for the host code in live mode (no hint), says when it is wrong, and signs in and out', async () => {
    liveMode();
    fakeLive();
    const p = await openPage(app, '/host');
    await p.until(() => p.$('#code').length, 'the sign-in');
    assert.equal(p.$('#code').val(), '');
    assert.ok(!p.text('#host form').includes('In demo mode'));
    p.type('#code', 'wrong');
    p.click('#host form button[type="submit"]');
    await p.until(() => p.$('[data-login-error].alert').length, 'the error');
    assert.equal(p.text('[data-login-error]'), 'That host code is not right.');
    p.type('#code', 'live-code');
    p.click('#host form button[type="submit"]');
    await p.until(() => p.$('#host .page-head').length, 'the dashboard');
    assert.equal(p.text('#host .page-head .muted'), 'Live: meetings on your Meet Hour account.');
    assert.ok(p.jar.getCookieStringSync(app.base).includes('kit_host='));
    assert.equal(p.document.cookie, ''); // httpOnly: the page never holds the sign-in
    p.click('[data-sign-out]');
    await p.until(() => p.$('#code').length, 'the sign-in again');
  });

  it('shows "Scheduled on Meet Hour" for sessions scheduled in live mode', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'classroom';
    fakeLive();
    const jar = new CookieJar();
    jar.setCookieSync(`kit_host=${kit.hostCookieValue()}`, app.base);
    const p = await openPage(app, '/host', { jar });
    await p.until(() => p.$('form[aria-labelledby="add-title"]').length, 'the new class form');
    p.type('#title', 'Algebra revision');
    p.$('#startsAt').val('2030-05-06T10:00');
    p.click('form[aria-labelledby="add-title"] button[type="submit"]');
    await p.until(() => p.text('[data-panel]').includes('Algebra revision') && p.$('[data-scheduled]').length, 'the scheduled class');
    assert.equal(p.text('[data-scheduled]'), 'Scheduled on Meet Hour');
    assert.equal(load().sessions.find((s) => s.title === 'Algebra revision')?.meetingId, 'MHR1');
  });

  it('opens a tab from the address, and keeps the tab in the address', async () => {
    const p = await openPage(app, '/host?tab=webhooks', { jar: await hostJar() });
    await p.until(() => p.$('[data-webhook-test]').length, 'the webhooks tab');
    assert.equal(p.$('[data-tab="webhooks"]').attr('aria-selected'), 'true');
    p.click('[data-tab="recordings"]');
    assert.equal(p.window.location.search, '?tab=recordings');
    await p.until(() => p.text('[data-panel]').includes('Recordings of your meetings show here'), 'the recordings tab');
    p.click('[data-tab="contacts"]');
    await p.until(() => p.$('[data-panel] .row').length, 'the sample contacts');
    p.click('[data-tab="today"]');
    assert.equal(p.window.location.search, '');
  });

  it('saves Meeting settings and goes back to the use case\'s', async () => {
    const p = await openPage(app, '/host?tab=settings', { jar: await hostJar() });
    await p.until(() => p.$('.chips input').length, 'Meeting settings');
    const before = look.settings().toolbar;
    p.$('.chips input[value="chat"]').prop('checked', false).trigger('change');
    p.$('select[data-config="customResolution"]').val('1080').trigger('change');
    assert.equal(p.$('.card p.muted:contains("Full HD and Ultra HD")').prop('hidden'), false);
    p.click('[data-action="save"]');
    await p.until(() => p.text('[data-messages]').startsWith('Saved.'), 'saved');
    assert.ok(!look.settings().toolbar.includes('chat'));
    assert.equal(look.settings().config.customResolution, '1080');
    p.click('[data-action="reset"]');
    await p.until(() => p.text('[data-messages]') === 'Back to the use case\'s settings.', 'reset');
    assert.deepEqual(look.settings().toolbar, before);
  });

  it('shows the plan badge of use cases that need the Webinar plan', async () => {
    process.env.KIT_USE_CASE = 'town-hall';
    const p = await openPage(app, '/host', { jar: await hostJar() });
    await p.until(() => p.$('.badge.plan').length, 'the plan badge');
    assert.deepEqual([p.text('.badge.plan'), p.$('.badge.plan').attr('data-plan')], ['Needs the Meet Hour Webinar plan in live mode', 'webinar']);
  });
});

describe('meetings', () => {
  it('sends a guest who is not admitted yet back to the waiting room', async () => {
    const { booking, guestToken } = await book();
    const p = await openPage(app, `/visit/${booking.id}?t=${guestToken}`);
    await p.until(() => p.navigations.length, 'the waiting room');
    assert.deepEqual(p.navigations, [`/visit/${booking.id}/waiting?t=${guestToken}`]);
  });

  it('shows the end of the meeting to the guest, and takes the host back to the dashboard', async () => {
    process.env.KIT_USE_CASE = 'booking';
    const { booking, session, guestToken } = await book();
    let p = await openPage(app, `/visit/${booking.id}?t=${guestToken}`);
    await p.until(() => p.meetings.length, 'the meeting');
    assert.match(p.text('.meeting-bar .badge'), /^Demo meeting · ends /);
    p.meetings[0].listeners.readyToClose();
    assert.equal(p.text('#visit h1'), fill(useCase().copy.visit.ended));
    p.close();
    p = await openPage(app, `/host/session/${session.id}`, { jar: await hostJar() });
    await p.until(() => p.meetings.length, 'the host meeting');
    p.meetings[0].listeners.readyToClose();
    assert.deepEqual(p.navigations, ['/host']);
  });

  it('explains a meeting that cannot start (demo tokens not available)', async () => {
    process.env.KIT_USE_CASE = 'booking';
    fakeFetch({ 'starter-kits/demo/token': respond('<html>Not Found</html>', 404) });
    const { booking, guestToken } = await book();
    const p = await openPage(app, `/visit/${booking.id}?t=${guestToken}`);
    await p.until(() => p.$('#visit [role="alert"]').length, 'the problem');
    assert.equal(p.text('#visit h1'), 'Demo meetings are not available right now');
    assert.ok(p.text('#visit').includes('Client ID, Client Secret'));
  });

  it('sends anyone without the host code from the host and observer pages to the sign-in', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    const { session } = await book();
    for (const path of [`/host/session/${session.id}`, `/host/session/${session.id}/observe`]) {
      const p = await openPage(app, path);
      await p.until(() => p.navigations.length, 'the sign-in');
      assert.deepEqual(p.navigations, ['/host'], path);
      assert.equal(p.meetings.length, 0);
      p.close();
    }
  });

  it('gives the observer the ghost toolbar as the hidden owner in live mode', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'quality-review';
    process.env.KIT_JOIN_EARLY_MINUTES = String(60 * 24 * 7);
    fakeLive({ getjwt: (/** @type {any} */ body) => ({ success: true, jwt: fakeJwt(body.is_host === 1, 'MHR1') }) });
    const { session } = await book();
    const p = await openPage(app, `/host/session/${session.id}/observe`, { jar: await hostJar() });
    await p.until(() => p.meetings.length, 'the observer meeting');
    const o = p.meetings[0].options;
    assert.deepEqual([o.configOverwrite.toolbarButtons, moderator(o.jwt), o.roomName], [kit.GHOST_TOOLBAR, true, 'MHR1']);
    assert.equal(p.$('.alert[role="status"]').length, 0); // hidden: no "visible to others" note
    assert.equal(p.text('.observer-head p'), 'You watch without being shown.');
  });
});

describe('booking', () => {
  it('asks for a time first, and shows why a booking was refused', async () => {
    const p = await openPage(app, '/book');
    await p.until(() => p.$('[data-slots]').length && p.text('[data-slots]') !== 'Loading…', 'the times');
    p.type('#name', GUEST.name);
    p.type('#email', GUEST.email);
    p.click('#book-form button[type="submit"]');
    assert.equal(p.text('[data-details] .alert.error'), 'Please pick a time.');
    // Pick a free time (the first weekday that still has one), then someone else books it first.
    let startsAt = '';
    for (const day of p.$('[data-day]').toArray()) {
      if (day !== p.$('[data-day]')[0]) { p.click(day); await p.until(() => p.text('[data-slots]') !== 'Loading…', 'the times'); }
      const free = p.$('[data-slots] .slot:not([disabled])');
      if (free.length) { startsAt = String(free.attr('data-at')); p.click(free[0]); break; }
    }
    assert.ok(startsAt);
    assert.equal(p.$(`[data-at="${startsAt}"]`).attr('aria-pressed'), 'true');
    await kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', startsAt });
    p.click('#book-form button[type="submit"]');
    await p.until(() => p.$('[data-details] .alert.error').text() !== 'Please pick a time.' && p.$('[data-details] .alert.error').length, 'the refusal');
    assert.equal(p.text('[data-details] .alert.error'), 'Someone just booked this time. Please pick another.');
    assert.deepEqual([p.$('#book-form button[type="submit"]').prop('disabled'), p.text('#book-form button[type="submit"]')], [false, 'Book visit']);
    assert.equal(p.navigations.length, 0);
  });

  it('opens the waiting room with the private link after booking a class', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const p = await openPage(app, '/book');
    await p.until(() => p.$('.session-pick').length, 'the classes');
    assert.match(p.text('.session-pick .badge'), /^\d+ seats left$/);
    p.type('#name', GUEST.name);
    p.type('#email', GUEST.email);
    p.click('#book-form button[type="submit"]');
    await p.until(() => p.navigations.length, 'the waiting room');
    const b = /** @type {any} */ (load().bookings.find((x) => x.email === GUEST.email));
    assert.match(p.navigations[0], new RegExp(`^/visit/${b.id}/waiting\\?t=[\\w-]{43,}$`));
    assert.equal(p.window.localStorage.getItem(`kit-booking-${b.id}`), decodeURIComponent(p.navigations[0].split('?t=')[1]));
  });

  it('shows a wrong or missing booking link as an error', async () => {
    const { booking } = await book();
    const p = await openPage(app, `/visit/${booking.id}/waiting?t=wrong`);
    await p.until(() => p.$('#waiting .alert.error').length, 'the error');
    assert.equal(p.text('#waiting .alert.error'), 'This booking was not found.');
  });
});
