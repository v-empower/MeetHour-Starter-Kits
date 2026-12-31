// The pages' hx- attributes against the running app, with test/hx.js playing htmx (jsdom): every hx-get / hx-post on
// every page and fragment of every use case is a real route whose hx-target is on the page, and following them does
// the job: booking, the waiting room, tokens by role (guest participant, host moderator, observer), payments (test
// payments and Stripe Checkout), orders, the silent observer, webhooks and Meeting settings.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { catalog, fill, useCase, vars } from '../src/lib/kit.js';
import * as kit from '../src/lib/service.js';
import * as look from '../src/lib/conference.js';
import { load } from '../src/lib/store.js';
import { cleanup, fakeDemoRoles, fakeFetch, demoAnswer, fakeJwt, firstFreeSlot, isModerator, sent, setup, startApp } from './helpers.js';
import { hxElements, hxRequest, parse, routeExists, swap } from './hx.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(() => { setup(); fakeDemoRoles(); });
afterEach(cleanup);

/** @typedef {{ path: string, doc: Document }} Page */

/** Open a page (cookies kept, like a browser). @returns {Promise<Page>} */
async function open(/** @type {string} */ path) {
  const r = await app.request('GET', path, { keep: true, headers: { Accept: 'text/html' } });
  assert.equal(r.status, 200, `GET ${path}`);
  return { path, doc: parse(r.text) };
}

/** Every hx- element of the page asks for a real route, and its hx-target is on the page. */
function checkRoutes(/** @type {Page} */ page) {
  for (const el of hxElements(page.doc)) {
    const { method, url } = hxRequest(el);
    assert.ok(routeExists(app.routes, method, url), `${page.path}: ${method} ${url} is not a route`);
    const target = el.closest('[hx-target]')?.getAttribute('hx-target');
    if (target && target !== 'this') assert.ok(page.doc.querySelector(target), `${page.path}: hx-target ${target} of ${method} ${url} is not on the page`);
  }
}

/** Click an hx- element: send its request and swap the answer in (unless htmx would not). */
async function click(/** @type {Page} */ page, /** @type {Element | null} */ el) {
  assert.ok(el, `${page.path}: element not found`);
  const req = hxRequest(el);
  assert.ok(routeExists(app.routes, req.method, req.url), `${req.method} ${req.url} is not a route`);
  const answer = await app.hx(req, page.path);
  const swapped = !answer.headers.get('hx-redirect') && ((answer.status >= 200 && answer.status < 300 && answer.status !== 204) || answer.status === 422);
  if (swapped) swap(el, answer);
  return answer;
}

const $ = (/** @type {Page} */ page, /** @type {string} */ selector) => page.doc.querySelector(selector);
const text = (/** @type {Page} */ page, /** @type {string} */ selector) => ($(page, selector)?.textContent ?? '').trim().replace(/\s+/g, ' ');
/** The join answer the meeting slot carries. */
const joinOf = (/** @type {Page} */ page) => JSON.parse(/** @type {string} */ ($(page, '[data-meeting]')?.getAttribute('data-join')));

/** Sign the host in with the sign-in form, then open the dashboard. */
async function hostDashboard(tab = '') {
  let page = await open('/host');
  const form = $(page, '#host-login');
  if (form) {
    /** @type {HTMLInputElement} */ ($(page, '#code')).value = 'demo';
    const answer = await click(page, form);
    assert.equal(answer.headers.get('hx-redirect'), '/host');
    assert.match(String(answer.headers.get('set-cookie')), /^kit_host=/);
  }
  page = await open(tab ? `/host?tab=${tab}` : '/host');
  assert.ok($(page, '#host-body'), 'signed in');
  return page;
}

/** Book the use case's way with the booking form. @returns {Promise<Page>} the waiting room */
async function bookWithForm(/** @type {string} */ name) {
  const page = await open('/book');
  const flow = useCase().flow;
  if (flow === 'one_to_one') {
    await click(page, $(page, '.day:nth-child(2)'));
    assert.equal($(page, '.day:nth-child(2)')?.getAttribute('aria-pressed'), 'true');
    await click(page, $(page, '.slot:not([disabled])'));
    assert.ok(/** @type {HTMLInputElement} */ ($(page, 'input[name=startsAt]')).value);
  } else if (flow === 'group' || flow === 'webinar') {
    assert.ok(/** @type {HTMLInputElement} */ ($(page, 'input[name=sessionId]')).value, 'a session is picked');
  }
  /** @type {HTMLInputElement} */ ($(page, '#name')).value = name;
  /** @type {HTMLInputElement} */ ($(page, '#email')).value = `${name.split(' ')[0].toLowerCase()}@example.com`;
  const answer = await click(page, $(page, '#book-form'));
  const to = String(answer.headers.get('hx-redirect'));
  assert.match(to, /^\/visit\/b_[\w-]+\/waiting\?t=[\w-]{43,}$/);
  return open(to);
}

describe('booking and the waiting room', () => {
  it('books a visit, checks in, is admitted by the host and joins as a participant; the host joins the same meeting as moderator', async () => {
    let book = await open('/book');
    checkRoutes(book);
    // Submitting without a name: the details card comes back with the error (422), the picker stays.
    const refused = await click(book, $(book, '#book-form'));
    assert.equal(refused.status, 422);
    assert.match(text(book, '#details .alert.error'), /Please pick a time|Please enter your name/);

    const waiting = await bookWithForm('Pat Flow');
    checkRoutes(waiting);
    assert.equal(text(waiting, '#waiting-status h1'), 'Patient waiting room');
    assert.ok(text(waiting, '.pay-note').startsWith('Demo mode: no Meet Hour account is connected'));
    await click(waiting, $(waiting, '[data-checkin]'));
    assert.ok($(waiting, '.pulse'), 'checked in');
    const id = /** @type {string} */ (waiting.path.match(/\/visit\/([^/]+)\//)?.[1]);
    assert.equal(load().bookings.find((b) => b.id === id)?.status, 'waiting');

    // The poll gets 204 while nothing changes.
    const poll = await click(waiting, $(waiting, '#waiting-status'));
    assert.equal(poll.status, 204);

    const host = await hostDashboard();
    checkRoutes(host);
    const row = Array.from(host.doc.querySelectorAll('#today-lists .row')).find((r) => r.textContent?.includes('Pat Flow'));
    await click(host, row?.querySelector('[data-admit]') ?? null);
    assert.ok(!Array.from(host.doc.querySelectorAll('#today-lists [data-admit]')).some((b) => b.closest('.row')?.textContent?.includes('Pat Flow')));

    // Admitted: the next poll opens the meeting page.
    const moved = await click(waiting, $(waiting, '#waiting-status'));
    const visitUrl = String(moved.headers.get('hx-redirect'));
    assert.match(visitUrl, new RegExp(`^/visit/${id}\\?t=`));
    const visit = await open(visitUrl);
    checkRoutes(visit);
    await click(visit, $(visit, '#visit'));
    checkRoutes(visit);
    const guest = joinOf(visit);
    assert.equal(guest.role, 'guest');
    assert.equal(isModerator(guest.jwt), false);
    assert.deepEqual(guest.conference.toolbar, look.settings().toolbar);
    assert.ok(guest.scriptUrl.startsWith('https://api.meethour.io/libs/'));
    assert.equal($(visit, '[data-meeting]')?.getAttribute('data-leave-target'), '#visit');

    const sessionId = /** @type {string} */ (load().bookings.find((b) => b.id === id)?.sessionId);
    const hostView = await open(`/host/session/${sessionId}`);
    await click(hostView, $(hostView, '#visit'));
    const moderator = joinOf(hostView);
    assert.equal(moderator.role, 'host');
    assert.equal(isModerator(moderator.jwt), true);
    assert.equal(moderator.meetingId, guest.meetingId);
    assert.equal(text(hostView, '.meeting-bar h1'), 'Clinician view');

    // Leave: the meeting page shows the end card.
    await click(visit, $(visit, '.meeting-bar button'));
    assert.equal(text(visit, '#visit h1'), 'Your visit has ended. Take care.');

    // A wrong token gets nothing.
    book = await open(`/visit/${id}/waiting?t=wrong`);
    assert.equal(text(book, '#waiting-status .alert.error'), 'This booking was not found.');
    assert.equal(hxElements(book.doc).length, 0);
  });

  it('keeps the queue in the waiting room until the host admits, and lets classes join at once', async () => {
    process.env.KIT_USE_CASE = 'support';
    const queued = await bookWithForm('Sue Queue');
    assert.ok($(queued, '.pulse'));
    const visitPage = await open(queued.path.replace('/waiting', ''));
    const notYet = await click(visitPage, $(visitPage, '#visit'));
    assert.equal(notYet.headers.get('hx-redirect'), queued.path);

    process.env.KIT_USE_CASE = 'classroom';
    rmSync(/** @type {string} */ (process.env.KIT_STORE_PATH), { force: true });
    const seat = await bookWithForm('Cara Class');
    const join = $(seat, '#waiting-status a.btn[href^="/visit/"]');
    assert.ok(join, 'join link');
    const visit = await open(/** @type {string} */ (join.getAttribute('href')));
    await click(visit, $(visit, '#visit'));
    assert.equal(joinOf(visit).role, 'guest');
  });

  it('answers a taken slot with the error and the times as they are now', async () => {
    const page = await open('/book');
    await click(page, $(page, '.day:nth-child(2)'));
    await click(page, $(page, '.slot:not([disabled])'));
    const at = /** @type {HTMLInputElement} */ ($(page, 'input[name=startsAt]')).value;
    await kit.createBooking({ name: 'Someone', email: 'someone@example.com', startsAt: at });
    /** @type {HTMLInputElement} */ ($(page, '#name')).value = 'Late Larry';
    /** @type {HTMLInputElement} */ ($(page, '#email')).value = 'larry@example.com';
    const answer = await click(page, $(page, '#book-form'));
    assert.equal(answer.status, 422);
    assert.equal(text(page, '#details .alert.error'), 'Someone just booked this time. Please pick another.');
    assert.equal(/** @type {HTMLInputElement} */ ($(page, '#name')).value, 'Late Larry');
    // The picker came back out of band: the same day with that time taken, nothing picked.
    assert.equal(/** @type {HTMLInputElement} */ ($(page, 'input[name=startsAt]')).value, '');
    assert.equal($(page, '.day:nth-child(2)')?.getAttribute('aria-pressed'), 'true');
    assert.ok($(page, `.slot[data-at="${at}"]`)?.hasAttribute('disabled'));
  });
});

describe('payments', () => {
  it('takes a test payment in the waiting room, and on the meeting page before joining', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    const waiting = await bookWithForm('Paula Payer');
    checkRoutes(waiting);
    assert.equal(text(waiting, '[data-pay]'), 'Pay $25.00');
    assert.equal(text(waiting, '[data-pay-step] .pay-note'), 'Test payment: no money is taken.');
    assert.ok(!$(waiting, '#waiting-status a.btn[href^="/visit/"]'), 'no join link while unpaid');
    await click(waiting, $(waiting, '[data-pay]'));
    assert.ok(!$(waiting, '[data-pay-step]'));
    assert.equal(text(waiting, '.kv .badge.live'), 'Paid · $25.00');
    assert.ok($(waiting, '#waiting-status a.btn[href^="/visit/"]'));

    const second = await bookWithForm('Quinn Later');
    const visit = await open(second.path.replace('/waiting', ''));
    await click(visit, $(visit, '#visit'));
    checkRoutes(visit);
    assert.ok($(visit, '.pay-card [data-pay-step]'), 'the payment step on the meeting page');
    await click(visit, $(visit, '[data-pay]'));
    assert.equal(joinOf(visit).role, 'guest');

    const host = await hostDashboard();
    assert.ok(text(host, '#today-lists').includes('Paid'));
  });

  it('sends the browser to Stripe Checkout and back to the page it paid on', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    process.env.STRIPE_SECRET_KEY = 'sk_test_kit';
    process.env.KIT_PUBLIC_URL = app.base;
    let paid = false;
    fakeFetch({
      'starter-kits/demo/token': (/** @type {any} */ body) => ({ ...demoAnswer(body), jwt: fakeJwt(body.role === 'host', 'MH1') }),
      'checkout/sessions/cs_1': () => ({ id: 'cs_1', payment_status: paid ? 'paid' : 'unpaid' }),
      'checkout/sessions': { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' },
    });
    const waiting = await bookWithForm('Stella Stripe');
    assert.ok(!$(waiting, '[data-pay-step] .pay-note'), 'no test-payment notice with Stripe');
    const answer = await click(waiting, $(waiting, '[data-pay]'));
    assert.equal(answer.headers.get('hx-redirect'), 'https://checkout.stripe.com/c/pay/cs_1');
    const form = new URLSearchParams(String(sent('checkout/sessions')));
    assert.ok(String(form.get('success_url')).startsWith(`${app.base}/visit/`));
    assert.ok(String(form.get('success_url')).endsWith('&checkout=1'));
    assert.equal(form.get('line_items[0][price_data][unit_amount]'), '2500');
    // Back from Stripe: the page says so, and once Stripe has it paid the waiting room shows it.
    const back = await open(`${waiting.path}&checkout=1`);
    assert.ok(text(back, '[data-pay-step]').includes('Back from payment?'));
    paid = true;
    const poll = await click(back, $(back, '#waiting-status'));
    assert.equal(poll.status, 200);
    assert.equal(text(back, '.kv .badge.live'), 'Paid · $25.00');
  });
});

describe('orders', () => {
  it('buys from the shop with test payments, keeps the orders on this browser and shows them to the host', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    let home = await open('/');
    checkRoutes(home);
    const refused = await click(home, $(home, '[data-buy]'));
    assert.equal(refused.status, 422);
    assert.equal(text(home, '#shop-status .alert.error'), 'Please enter your name.');
    /** @type {HTMLInputElement} */ ($(home, '#shop-name')).value = 'Bea Buyer';
    /** @type {HTMLInputElement} */ ($(home, '#shop-email')).value = 'bea@example.com';
    /** @type {HTMLSelectElement} */ ($(home, '#qty-1')).value = '2';
    const answer = await click(home, $(home, '[data-buy]'));
    assert.match(String(answer.headers.get('set-cookie')), /^kit_orders=.+HttpOnly/);
    assert.equal(text(home, '#shop-status .alert'), 'Thank you! Your order is paid.');
    const product = useCase().products?.[0];
    assert.equal(text(home, '#shop-status .order-row .who span'), `${product?.name} × 2`);
    const order = load().orders[0];
    assert.deepEqual([order.quantity, order.amount, order.status, order.buyerName], [2, Number(product?.price) * 2, 'paid', 'Bea Buyer']);

    home = await open('/');
    assert.equal(home.doc.querySelectorAll('#shop-status .order-row').length, 1, 'kept on this browser');
    const visit = await open('/visit/b_none?t=x');
    assert.ok($(visit, '.shop-panel #shop-status .order-row'), 'the meeting page shows the shop and the orders too');

    const host = await hostDashboard();
    await click(host, $(host, '#tab-orders'));
    checkRoutes(host);
    assert.ok(text(host, '#orders-list').includes('Bea Buyer'));
    assert.equal((await click(host, $(host, '#orders-list'))).status, 204);
  });

  it('sends orders to Stripe Checkout and checks them again after the buyer comes back', async () => {
    process.env.KIT_USE_CASE = 'fundraising';
    process.env.STRIPE_SECRET_KEY = 'sk_test_kit';
    let paid = false;
    fakeFetch({
      'checkout/sessions/cs_9': () => ({ id: 'cs_9', payment_status: paid ? 'paid' : 'unpaid' }),
      'checkout/sessions': { id: 'cs_9', url: 'https://checkout.stripe.com/c/pay/cs_9' },
    });
    const home = await open('/');
    /** @type {HTMLInputElement} */ ($(home, '#shop-name')).value = 'Gil Giver';
    /** @type {HTMLInputElement} */ ($(home, '#shop-email')).value = 'gil@example.com';
    const answer = await click(home, $(home, '[data-buy]'));
    assert.equal(answer.headers.get('hx-redirect'), 'https://checkout.stripe.com/c/pay/cs_9');
    assert.ok(String(new URLSearchParams(String(sent('checkout/sessions'))).get('success_url')).endsWith('/?checkout=order'));
    const back = await open('/?checkout=order');
    assert.equal(text(back, '#shop-status p.muted'), useCase().copy.pay?.back);
    assert.equal($(back, '#shop-status')?.getAttribute('hx-trigger'), 'every 4s');
    paid = true;
    await click(back, $(back, '#shop-status'));
    assert.equal(text(back, '#shop-status .alert'), fill(useCase().copy.shop?.ordered, vars()));
    assert.equal($(back, '#shop-status')?.getAttribute('hx-trigger'), null, 'stops asking once paid');
    assert.equal(load().orders[0].status, 'paid');
  });
});

describe('the silent observer', () => {
  it('watches a quality review with the ghost toolbar, visible in demo mode', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    const host = await hostDashboard();
    const link = $(host, '[data-observe]');
    assert.ok(link, 'Observe silently on the dashboard');
    const page = await open(/** @type {string} */ (link.getAttribute('href')));
    checkRoutes(page);
    await click(page, $(page, '#visit'));
    const join = joinOf(page);
    assert.equal(join.role, 'observer');
    assert.equal(join.observerVisible, true);
    assert.equal(isModerator(join.jwt), false);
    assert.deepEqual(join.conference.toolbar, kit.GHOST_TOOLBAR);
    assert.equal(text(page, '.observer-head h1'), useCase().copy.observer?.title);
    assert.equal(text(page, '.alert[role=status]'), useCase().copy.observer?.visible);
    assert.equal(sent('demo/token').name, `${useCase().hostLabel} (observer)`);
  });

  it('is not there for other use cases, and needs the host code', async () => {
    const sid = kit.overview().upcoming[0].session.id;
    assert.equal((await app.request('GET', `/host/session/${sid}/observe`, { keep: true })).status, 404);
    const r = await app.request('POST', `/host/session/${sid}/observe`, { headers: { 'HX-Request': 'true' } });
    assert.deepEqual([r.status, r.headers.get('hx-redirect')], [401, '/host']);
  });
});

describe('webhooks and Meeting settings', () => {
  it('sends a signed test webhook from the Webhooks tab and lists it', async () => {
    const host = await hostDashboard('webhooks');
    checkRoutes(host);
    assert.equal(text(host, '#events-list'), 'No events yet.');
    await click(host, $(host, '[data-webhook-test]'));
    assert.equal(text(host, '#host-alerts .alert'), 'Test webhook received and its signature checked.');
    assert.equal(text(host, '#events-list .row strong'), 'test');
    assert.equal(load().events[0].verified, true);
    assert.equal((await click(host, $(host, '#events-list'))).status, 204);
  });

  it('changes the toolbar with a preview, saves it for the next join, and resets to the use case', async () => {
    const host = await hostDashboard('settings');
    checkRoutes(host);
    const before = look.settings().toolbar;
    const box = /** @type {HTMLInputElement} */ ($(host, 'input[name=toolbar][value=whiteboard]'));
    assert.equal(box.checked, false);
    box.checked = true;
    await click(host, $(host, '#settings-form'));
    assert.equal(text(host, '#settings-preview p.muted').split(' ')[0], String(before.length + 1));
    assert.deepEqual(look.settings().toolbar, before, 'the preview saves nothing');
    // Video quality Full HD shows the plan note; the fields stay as they are (the source did not change).
    /** @type {HTMLSelectElement} */ ($(host, '#c-customResolution')).value = '1080';
    await click(host, $(host, '#settings-form'));
    assert.equal(/** @type {HTMLElement} */ ($(host, '#hd-note')).hidden, false);
    await click(host, $(host, '#settings-save'));
    assert.equal(text(host, '#settings-messages .alert'), 'Saved. Meetings joined from now on use these settings.');
    assert.deepEqual(look.settings().toolbar, [...before, 'whiteboard']);
    assert.equal(look.settings().config.customResolution, '1080');
    await click(host, $(host, '#settings-reset'));
    assert.deepEqual(look.settings().toolbar, useCase().conference.toolbar);
    assert.equal(text(host, '#settings-messages .alert'), "Back to the use case's settings.");
  });

  it('adds classes in the kit time zone and shows refusals above the tabs', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    process.env.KIT_TIMEZONE = 'America/New_York';
    const host = await hostDashboard();
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    /** @type {HTMLInputElement} */ ($(host, '#title')).value = 'Algebra';
    /** @type {HTMLInputElement} */ ($(host, '#startsAt')).value = `${day}T10:00`;
    await click(host, $(host, '#add-session'));
    const added = load().sessions.find((s) => s.title === 'Algebra');
    assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(new Date(String(added?.startsAt))), '10:00');
    assert.ok(text(host, '#today-lists').includes('Algebra'));
    assert.equal(/** @type {HTMLInputElement} */ ($(host, '#title')).value, '', 'a fresh form');
    /** @type {HTMLInputElement} */ ($(host, '#title')).value = 'Past';
    /** @type {HTMLInputElement} */ ($(host, '#startsAt')).value = '2020-01-01T10:00';
    const refused = await click(host, $(host, '#add-session'));
    assert.equal(refused.status, 422);
    assert.equal(text(host, '#host-alerts .alert.error'), 'Enter a title and a start time in the future.');
  });

  it('sends hosts without the code to the sign-in page from every host fragment', async () => {
    for (const r of app.routes.filter((x) => x.path.startsWith('/host/') && !x.path.startsWith('/host/session/:id') && !['/host/login', '/host/logout'].includes(x.path))) {
      const path = r.path.replace(':id', 'x').replace(':tab', 'today').replace(':which', 'contacts');
      const answer = await app.request(r.method, path, { headers: { 'HX-Request': 'true' } });
      assert.deepEqual([answer.status, answer.headers.get('hx-redirect')], [401, '/host'], `${r.method} ${path}`);
    }
  });
});

describe('every hx- attribute is a route', () => {
  it('on every page and fragment of every use case', async () => {
    for (const key of Object.keys(catalog().useCases)) {
      process.env.KIT_USE_CASE = key;
      rmSync(/** @type {string} */ (process.env.KIT_STORE_PATH), { force: true });
      const u = useCase();
      const input = u.flow === 'one_to_one' ? { startsAt: firstFreeSlot(kit) } : u.flow === 'queue' ? {} : { sessionId: kit.sessions().sessions[0].id };
      const { booking, guestToken } = await kit.createBooking({ name: 'Route Check', email: 'route@example.com', ...input });
      const pages = [await open('/'), await open('/book'), await open(`/visit/${booking.id}/waiting?t=${guestToken}`)];
      const visit = await open(`/visit/${booking.id}?t=${guestToken}`);
      await click(visit, $(visit, '#visit'));
      pages.push(visit);
      const host = await hostDashboard();
      for (const tab of Array.from(host.doc.querySelectorAll('[role=tab]'))) {
        await click(host, host.doc.getElementById(/** @type {string} */ (tab.id)));
        const lazy = $(host, '[data-panel] [hx-trigger=load]');
        if (lazy) await click(host, lazy);
        checkRoutes(host);
      }
      const hostView = await open(`/host/session/${booking.sessionId}`);
      await click(hostView, $(hostView, '#visit'));
      pages.push(hostView);
      if (u.observer) pages.push(await open(`/host/session/${booking.sessionId}/observe`));
      for (const page of pages) checkRoutes({ ...page, path: `${key} ${page.path}` });
      assert.equal(pages.length, u.observer ? 6 : 5, key);
    }
  });
});
