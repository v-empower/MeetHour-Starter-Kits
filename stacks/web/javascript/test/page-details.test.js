// The pages in a browser (jsdom), the details: escaping, the config fallback, live mode, Stripe Checkout, errors, the
// light / dark switch, the host dashboard's tabs, sign-in and Meeting settings, leaving a meeting.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fill, useCase, vars } from '../src/kit.js';
import { cleanup, fakeLive, liveMode, respond, setup, startApp } from './helpers.js';
import { browser, fakeDemoService, restoreGlobals } from './dom.js';
import { esc, html, money } from '../public/js/kit.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(async () => { restoreGlobals(); await app.close(); });
beforeEach(() => { setup(); fakeDemoService(); });
afterEach(cleanup);

const STRIPE = {
  'api.stripe.com/v1/checkout/sessions': (/** @type {any} */ _body, /** @type {string} */ url, /** @type {string} */ method) => (method === 'POST'
    ? { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', payment_status: 'unpaid' }
    : { id: url.split('/').pop(), payment_status: 'unpaid' }),
};

/** Book through the booking page; answers the waiting room's address, the booking id and the guest token. */
async function book(/** @type {ReturnType<typeof browser>} */ b, name = 'Riley Tester') {
  const page = await b.open('/book');
  const slot = page.$('.slot:not([disabled])');
  if (slot) await page.click(slot);
  page.type('#name', name);
  page.type('#email', 'riley@example.com');
  await page.submit('#book-form');
  const m = /^\/visit\/([\w-]+)\/waiting\?t=([\w%-]+)$/.exec(page.nav.to ?? '');
  assert.ok(m, `booked (${page.text('[data-error]')})`);
  return { waiting: m[0], id: m[1], token: m[2] };
}

describe('page markup', () => {
  it('escapes every value put into html``', () => {
    assert.equal(esc(`<b title="x">Ann's & co</b>`), '&lt;b title=&quot;x&quot;&gt;Ann&#x27;s &amp; co&lt;/b&gt;');
    const name = '<img src=x onerror=alert(1)>';
    assert.equal(String(html`<p>${name}</p>`), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    assert.equal(String(html`<ul>${['a', html`<li>${'<b>'}</li>`]}</ul>`), '<ul>a<li>&lt;b&gt;</li></ul>');
    assert.equal(String(html`${null}${undefined}${false}${0}`), '0');
    assert.equal(money(2500, 'USD'), '$25.00');
    assert.equal(money(500, 'JPY'), '¥500');
  });

  it('shows names and brands as text, never as markup', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: `Ann's <img src=x onerror=alert(1)>` });
    const b = browser(app);
    let page = await b.open('/');
    assert.equal(page.text('.brand-name'), `Ann's <img src=x onerror=alert(1)>`);
    assert.equal(page.$$('.brand-name img, .footer img').length, 0);
    assert.equal(page.document.title, `Ann's <img src=x onerror=alert(1)>`);
    const booked = await book(b, '<script>alert(1)</script> Riley');
    page = await b.open(booked.waiting);
    assert.ok(page.text('.kv').includes('<script>alert(1)</script> Riley'));
    assert.equal(page.$$('.kv script').length, 0);
  });
});

describe('pages', () => {
  it('render from GET /api/kit/config when the page carries no config', async () => {
    const b = browser(app);
    const page = await b.open('/', { withoutConfig: true });
    assert.ok(b.requests.some((r) => r.path === '/api/kit/config'));
    assert.ok(page.text('.hero h1').length > 10);
    assert.equal(page.text('.brand-name'), 'Clinic');
  });

  it('show the theme logo of my-brand kits', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_LOGO_URL: 'https://example.com/bright.svg' });
    const page = await browser(app).open('/');
    assert.equal(page.$('.brand-mark img')?.getAttribute('src'), 'https://example.com/bright.svg');
  });

  it('follow the light / dark switch and keep the choice on this device', async () => {
    const b = browser(app, { scheme: 'dark' });
    let page = await b.open('/');
    const button = /** @type {HTMLElement} */ (page.$('[data-theme-toggle]'));
    assert.equal(button.getAttribute('aria-label'), 'Use light mode');
    await page.click(button);
    assert.equal(page.document.documentElement.dataset.scheme, 'light');
    assert.equal(b.localStorage.getItem('kit-scheme'), 'light');
    assert.equal(button.getAttribute('aria-label'), 'Use dark mode');
    page = await b.open('/book');
    assert.equal(page.$('[data-theme-toggle]')?.getAttribute('aria-label'), 'Use dark mode');
  });

  it('drop the Meet Hour line for white-label kits', async () => {
    process.env.KIT_USE_CASE = 'white-label';
    const page = await browser(app).open('/');
    assert.equal(page.text('.footer .wrap span:last-child'), 'Photo: Unsplash');
  });

  it('link the queue from the header ("Join the queue") and the host for use cases without booking', async () => {
    process.env.KIT_USE_CASE = 'support';
    let page = await browser(app).open('/');
    const cta = fill(useCase().copy.cta, vars());
    assert.ok(page.$$('.nav a').some((a) => a.getAttribute('href') === '/book' && a.textContent === cta));
    process.env.KIT_USE_CASE = 'team-meetings';
    page = await browser(app).open('/');
    const u = useCase();
    assert.equal(page.$('.hero .btn')?.getAttribute('href'), u.pages.includes('book') ? '/book' : '/host');
  });
});

describe('booking and waiting', () => {
  it('asks for a time before booking, and shows the kit API error', async () => {
    const page = await browser(app).open('/book');
    page.type('#name', 'Riley Tester');
    page.type('#email', 'riley@example.com');
    await page.submit('#book-form');
    assert.equal(page.text('[data-error]'), 'Please pick a time.');
    await page.click('.slot:not([disabled])');
    page.type('#email', 'not-an-email');
    await page.submit('#book-form');
    assert.ok(page.text('[data-error]').length > 0);
    assert.equal(page.nav.to, null);
  });

  it('sends paid bookings to Stripe Checkout and says so when they come back', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    fakeDemoService(STRIPE);
    const b = browser(app);
    const booked = await book(b);
    let page = await b.open(booked.waiting);
    assert.ok(!page.text('[data-pay-step]').includes(useCase().copy.pay.test), 'no test-payment note with Stripe');
    await page.click('[data-pay]');
    assert.equal(page.nav.to, 'https://checkout.stripe.com/c/pay/cs_test_1');
    assert.ok(page.text('[data-pay-step]').includes(useCase().copy.pay.redirect));
    page = await b.open(`/visit/${booked.id}/waiting?checkout=1`);
    assert.ok(page.text('[data-pay-step]').includes(useCase().copy.pay.back));
    // The meeting page shows the payment step too while unpaid (402 payment_required).
    page = await b.open(`/visit/${booked.id}`);
    assert.ok(page.$('.pay-card [data-pay-step]'));
    assert.equal(page.meetings.length, 0);
  });

  it('sends orders to Stripe Checkout', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    fakeDemoService(STRIPE);
    const b = browser(app);
    const page = await b.open('/');
    assert.ok(!page.$('.shop-head .pay-note'), 'no test-payment note with Stripe');
    await page.click('[data-buy]');
    assert.equal(page.text('[data-shop-status]'), 'Please enter your name.');
    page.type('#shop-name', 'Riley Tester');
    page.type('#shop-email', 'riley@example.com');
    await page.click('[data-buy]');
    assert.equal(page.nav.to, 'https://checkout.stripe.com/c/pay/cs_test_1');
    assert.equal(JSON.parse(b.localStorage.getItem('kit-orders') ?? '[]').length, 1, 'the order is kept on this device');
  });

  it('sends a guest who is not admitted yet back to the waiting room', async () => {
    const b = browser(app);
    const booked = await book(b);
    const page = await b.open(`/visit/${booked.id}?t=${booked.token}`);
    assert.equal(page.meetings.length, 0, 'telehealth: not admitted yet');
    assert.equal(page.nav.to, `/visit/${booked.id}/waiting?t=${booked.token}`);
  });

  it('opens the meeting for the guest, and the "ended" card when they leave', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const c = browser(app);
    const cb = await book(c);
    const visit = await c.open(`/visit/${cb.id}?t=${cb.token}`);
    assert.equal(visit.meetings.length, 1);
    assert.ok(visit.text('.meeting-bar .badge').startsWith('Demo meeting · ends'));
    await visit.click('[data-leave]');
    assert.equal(visit.text('#visit h1'), fill(useCase().copy.visit.ended, vars()));
    assert.equal(visit.meetings[0].disposed, true);
  });

  it('explains when demo meetings cannot be had', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    fakeDemoService({ 'starter-kits/demo/token': respond({ success: false }, 404) });
    const b = browser(app);
    const booked = await book(b);
    const page = await b.open(`/visit/${booked.id}?t=${booked.token}`);
    assert.equal(page.text('#visit h1'), 'Demo meetings are not available right now');
    assert.ok(page.body.includes('Client ID, Client Secret'));
  });
});

describe('host dashboard', () => {
  it('refuses a wrong host code, signs in and out', async () => {
    const b = browser(app);
    let page = await b.open('/host');
    page.type('#code', 'wrong');
    await page.submit('[data-login]');
    assert.equal(page.text('[data-login-error]'), 'That host code is not right.');
    page.type('#code', 'demo');
    await page.submit('[data-login]');
    assert.ok(page.$('.tabs'));
    await page.click('[data-signout]');
    assert.ok(page.$('[data-login]'));
    assert.equal(b.cookies.has('kit_host'), false);
    page = await b.open('/host/session/s_1');
    assert.equal(page.nav.to, '/host', 'no host meeting without signing in');
  });

  it('opens a tab from ?tab= and keeps the tab in the address', async () => {
    process.env.KIT_USE_CASE = 'fundraising';
    const b = browser(app);
    let page = await b.open('/host');
    await page.submit('[data-login]');
    page = await b.open('/host?tab=orders');
    assert.equal(page.$('[aria-selected="true"]')?.getAttribute('data-tab'), 'orders');
    assert.ok(page.text('.card').includes('test payments'));
    await page.click('[data-tab="contacts"]');
    assert.equal(page.window.location.search, '?tab=contacts');
    assert.ok(page.$$('[data-list] .row').length > 0, 'demo contacts');
    await page.click('[data-tab="recordings"]');
    assert.ok(page.text('[data-list]').includes('Recordings of your meetings show here'));
    await page.click('[data-tab="today"]');
    assert.equal(page.window.location.search, '');
    assert.equal(page.text('.badge.plan'), useCase().copy.plan.webinar);
  });

  it('adds a class from the dashboard', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const b = browser(app);
    const page = await b.open('/host');
    await page.submit('[data-login]');
    page.type('#title', 'Algebra revision');
    page.type('#startsAt', '2030-05-06T10:00');
    await page.submit('[data-add-session]');
    assert.ok(page.text('[data-lists]').includes('Algebra revision'));
  });

  it('changes, saves and resets the Meeting settings', async () => {
    const b = browser(app);
    let page = await b.open('/host?tab=settings');
    await page.submit('[data-login]');
    page = await b.open('/host?tab=settings');
    const before = page.text('[data-counts]');
    const first = /** @type {HTMLInputElement} */ (page.$('[data-button]:checked'));
    first.checked = false;
    first.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    assert.notEqual(page.text('[data-counts]'), before, 'the preview follows the draft');
    assert.equal(/** @type {HTMLInputElement} */ (page.$('[data-source][value="account"]')).disabled, true, 'demo mode: the kit\'s own Config Settings');
    await page.click('[data-action="save"]');
    assert.ok(page.text('[data-messages]').startsWith('Saved.'));
    const saved = b.requests.filter((r) => r.path === '/api/kit/host/conference' && r.method === 'POST').at(-1);
    assert.ok(saved && !saved.body.toolbar.includes(first.dataset.button));
    await page.click('[data-action="reset"]');
    assert.equal(page.text('[data-counts]'), before);
  });

  it('shows "Scheduled on Meet Hour" in live mode, with no demo hints', async () => {
    liveMode();
    fakeLive();
    const b = browser(app);
    await book(b);
    let page = await b.open('/');
    assert.equal(page.$('.demo-ribbon'), null);
    assert.ok(!page.text('.footer').includes('Demo mode'));
    page = await b.open('/host');
    assert.equal(/** @type {HTMLInputElement} */ (page.$('#code')).value, '', 'live mode never shows the host code');
    page.type('#code', 'live-code');
    await page.submit('[data-login]');
    assert.ok(page.$$('.badge').some((x) => x.textContent === 'Scheduled on Meet Hour'));
    assert.ok(page.text('.page-head').includes('Live: meetings on your Meet Hour account.'));
  });

  it('shows the plan the account needs when Meet Hour says so', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'webinar';
    fakeLive({ 'webinar/schedule': respond({ success: false, message: 'Upgrade needed', code: 1181 }, 403) });
    const b = browser(app);
    const page = await b.open('/host');
    page.type('#code', 'live-code');
    await page.submit('[data-login]');
    page.type('#title', 'Launch webinar');
    page.type('#startsAt', '2030-05-06T10:00');
    await page.submit('[data-add-session]');
    assert.equal(page.text('[data-alerts]'), 'This needs the Meet Hour Webinar plan.');
  });
});
