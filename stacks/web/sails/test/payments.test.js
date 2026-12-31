const { afterEach, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const kit = require('../api/lib/service');
const stripe = require('../api/lib/stripe');
const { load } = require('../api/lib/store');
const { calls, cleanup, fakeDemo, fakeFetch, firstFreeSlot, respond, setup, writeKitConfig } = require('./helpers');

beforeEach(setup);
afterEach(cleanup);

const ORIGIN = 'http://kit.test';

async function rejectsWith(/** @type {() => unknown} */ fn, /** @type {string} */ code, /** @type {number} */ status) {
  await assert.rejects(async () => fn(), (/** @type {any} */ e) => e instanceof kit.KitError && e.code === code && e.status === status);
}

/** Stripe's answers: a new Checkout Session, and that session read back as paid or not. */
function fakeStripe(paid = false) {
  fakeFetch({
    'starter-kits/demo/token': (/** @type {any} */ b) => ({ success: true, meeting_id: 'MH1', passcode: 'p', jwt: 'j', domain: 'meethour.io', api_key: null, expires_at: new Date(Date.now() + 600_000).toISOString() }),
    'api.stripe.com/v1/checkout/sessions': (/** @type {any} */ _body, /** @type {string} */ url, /** @type {string} */ method) => (method === 'POST'
      ? { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', payment_status: 'unpaid' }
      : { id: url.split('/').pop(), payment_status: paid ? 'paid' : 'unpaid' }),
  });
}

describe('payments for paid bookings', () => {
  it('tells clients how the kit takes payments', () => {
    assert.equal(kit.payments(), null);
    process.env.KIT_USE_CASE = 'paid-sessions';
    assert.deepEqual(kit.payments(), { provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    Object.assign(process.env, { KIT_PRICE: '1999', KIT_CURRENCY: 'eur', STRIPE_SECRET_KEY: 'sk_test_x' });
    assert.deepEqual(kit.payments(), { provider: 'stripe', mode: 'booking', price: 1999, currency: 'EUR', label: 'Seat' });
    Object.assign(process.env, { KIT_PRICE: 'free', KIT_CURRENCY: 'euro' });
    assert.equal(kit.payments()?.price, 2500);
    assert.equal(kit.payments()?.currency, 'USD');
    process.env.KIT_USE_CASE = 'live-shopping';
    assert.deepEqual(kit.payments(), { provider: 'stripe', mode: 'products', price: null, currency: 'USD', label: null });
  });

  it('holds the seat unpaid, refuses to join until paid, and takes a test payment', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    fakeDemo();
    const s = kit.sessions().sessions[0];
    const { booking, guestToken } = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    assert.deepEqual([booking.paymentStatus, booking.amount, booking.currency], ['unpaid', 2500, 'USD']);
    assert.equal(kit.sessions().sessions[0].seatsLeft, s.seatsLeft - 1);
    await assert.rejects(() => kit.join(booking.id, guestToken), (/** @type {any} */ e) => e.code === 'payment_required' && e.status === 402 && e.message === 'Please pay to join.');
    await rejectsWith(() => kit.pay(booking.id, 'wrong', {}, ORIGIN), 'not_found', 404);
    const paid = await kit.pay(booking.id, guestToken, {}, ORIGIN);
    assert.equal(paid.booking.paymentStatus, 'paid');
    assert.equal(/** @type {any} */ (paid).checkoutUrl, undefined);
    assert.equal((await kit.pay(booking.id, guestToken, {}, ORIGIN)).booking.paymentStatus, 'paid'); // already paid: no new checkout
    assert.equal((await kit.join(booking.id, guestToken)).join.role, 'guest');
    assert.equal(calls.filter((c) => c.url.includes('stripe')).length, 0);
  });

  it('has sample guests who paid already, and no payment for other use cases', async () => {
    process.env.KIT_USE_CASE = 'marketplace';
    assert.ok(load().bookings.length === 0 && kit.overview().upcoming.flatMap((u) => u.bookings).every((/** @type {any} */ b) => b.paymentStatus === 'paid' && b.amount === 4900 && b.paidAt));
    process.env.KIT_USE_CASE = 'telehealth';
    const r = await kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: firstFreeSlot(kit) });
    const b = /** @type {any} */ (r.booking);
    assert.deepEqual([b.paymentStatus, b.amount, b.currency], ['none', undefined, undefined]);
    await rejectsWith(() => kit.pay(r.booking.id, r.guestToken, {}, ORIGIN), 'no_payment', 409);
  });

  it('sends Stripe Checkout the line, the buyer and where to come back, and keeps the session id to itself', async () => {
    process.env.KIT_USE_CASE = 'marketplace';
    Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_123', KIT_PUBLIC_URL: 'https://kit.example.com' });
    fakeStripe();
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: firstFreeSlot(kit) });
    const r = await kit.pay(booking.id, guestToken, { returnUrl: 'https://evil.example.com/x' }, ORIGIN);
    assert.equal(r.checkoutUrl, 'https://checkout.stripe.com/c/pay/cs_test_1');
    assert.equal(r.booking.paymentStatus, 'unpaid');
    assert.equal(/** @type {any} */ (r.booking).checkoutId, undefined);
    const call = /** @type {any} */ (calls.find((c) => c.method === 'POST' && c.url === 'https://api.stripe.com/v1/checkout/sessions'));
    assert.equal(call.headers.Authorization, 'Bearer sk_test_123');
    assert.equal(call.headers['Content-Type'], 'application/x-www-form-urlencoded');
    const form = Object.fromEntries(new URLSearchParams(call.body));
    assert.deepEqual(form, {
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '4900',
      'line_items[0][price_data][product_data][name]': 'Session: Marketplace', 'line_items[0][quantity]': '1',
      client_reference_id: booking.id, success_url: `https://kit.example.com/visit/${booking.id}/waiting?t=${guestToken}&paid=1`, cancel_url: `https://kit.example.com/visit/${booking.id}/waiting?t=${guestToken}`,
      customer_email: 'priya@example.com', 'metadata[booking_id]': booking.id,
    });
    assert.equal(load().bookings.find((b) => b.id === booking.id)?.checkoutId, 'cs_test_1');
    await kit.pay(booking.id, guestToken, { returnUrl: 'https://kit.example.com/visit/x?paid=1' }, ORIGIN);
    assert.equal(new URLSearchParams(/** @type {any} */ (calls.filter((c) => c.method === 'POST').at(-1)).body).get('success_url'), 'https://kit.example.com/visit/x?paid=1');
  });

  it('asks Stripe whether an open checkout was paid when the booking is looked at (no webhooks needed)', async () => {
    process.env.KIT_USE_CASE = 'marketplace';
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    fakeStripe(false);
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: firstFreeSlot(kit) });
    await kit.pay(booking.id, guestToken, {}, ORIGIN);
    assert.equal((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus, 'unpaid');
    fakeStripe(true);
    assert.equal((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus, 'paid');
    assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/v1/checkout/sessions/cs_test_1')));
  });

  it('answers Stripe errors as Stripe errors', async () => {
    process.env.KIT_USE_CASE = 'marketplace';
    process.env.STRIPE_SECRET_KEY = 'sk_test_bad';
    fakeFetch({ 'api.stripe.com': respond({ error: { message: 'Invalid API Key provided' } }, 401) });
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: firstFreeSlot(kit) });
    await assert.rejects(() => kit.pay(booking.id, guestToken, {}, ORIGIN), (e) => e instanceof stripe.StripeError && e.message === 'Invalid API Key provided');
  });
});

describe('products and orders', () => {
  it('lists the use case products, or kit.config.json products instead, and none for other use cases', () => {
    assert.deepEqual(kit.products(ORIGIN), { products: [] });
    process.env.KIT_USE_CASE = 'live-shopping';
    const { products } = kit.products(ORIGIN);
    assert.equal(products.length, 4);
    assert.deepEqual(products[0], { id: 'p_1', name: 'Linen apron', description: 'Stonewashed linen, adjustable straps.', price: 3200, currency: 'USD', imageUrl: '' });
    writeKitConfig({ theme: 'clinic', useCase: 'live-shopping', products: [{ id: 'x1', name: 'Poster', price: 900, image: 'https://cdn.example.com/p.png' }, { id: 'x2', name: 'Print', price: 500, currency: 'eur' }, { id: 'x3', name: 'Free', price: 0 }] });
    assert.deepEqual(kit.products(ORIGIN).products, [
      { id: 'x1', name: 'Poster', description: '', price: 900, currency: 'USD', imageUrl: 'https://cdn.example.com/p.png' },
      { id: 'x2', name: 'Print', description: '', price: 500, currency: 'EUR', imageUrl: '' },
    ]);
    writeKitConfig({ theme: 'clinic', useCase: 'live-shopping', products: [] });
    assert.equal(kit.products(ORIGIN).products.length, 4); // an empty list keeps the use case's products
  });

  it('takes test orders, paid at once, readable only with the order token', async () => {
    process.env.KIT_USE_CASE = 'fundraising';
    await rejectsWith(() => kit.createOrder({ productId: 'nope', name: 'Jo', email: 'jo@example.com' }, ORIGIN), 'not_found', 404);
    for (const [quantity, kept] of [[0, 1], [11, 10], [2.7, 2], ['two', 1], [-3, 1]]) assert.equal((await kit.createOrder({ productId: 'd_10', quantity, name: 'Jo', email: 'jo@example.com' }, ORIGIN)).order.quantity, kept);
    await rejectsWith(() => kit.createOrder({ productId: 'd_10', name: '', email: 'jo@example.com' }, ORIGIN), 'invalid', 422);
    await rejectsWith(() => kit.createOrder({ productId: 'd_10', name: 'Jo', email: 'nope' }, ORIGIN), 'invalid', 422);
    const r = await kit.createOrder({ productId: 'd_10', quantity: 3, name: 'Jordan Reyes', email: 'Jordan@Example.com' }, ORIGIN);
    assert.deepEqual(Object.keys(r), ['order', 'orderToken']);
    assert.deepEqual({ ...r.order, id: 'x', createdAt: 'x', paidAt: Boolean(r.order.paidAt) }, {
      id: 'x', productId: 'd_10', productName: 'Give $10', quantity: 3, amount: 3000, currency: 'USD', buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'paid', createdAt: 'x', paidAt: true,
    });
    assert.equal(load().orders.find((o) => o.id === r.order.id)?.tokenHash, createHash('sha256').update(r.orderToken).digest('hex'));
    assert.equal((await kit.createOrder({ productId: 'd_10', name: 'Jo', email: 'jo@example.com' }, ORIGIN)).order.quantity, 1);
    await rejectsWith(() => kit.getOrder(r.order.id, 'wrong'), 'not_found', 404);
    await rejectsWith(() => kit.getOrder(r.order.id, null), 'not_found', 404);
    assert.equal((await kit.getOrder(r.order.id, r.orderToken)).order.id, r.order.id);
    const orders = kit.overview().orders;
    assert.equal(orders.length, 7);
    assert.equal(orders[1].id, r.order.id); // latest first
    assert.equal(/** @type {any} */ (orders[0]).tokenHash, undefined);
  });

  it('sends product orders to Stripe Checkout with the quantity', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    fakeStripe(true);
    const r = await kit.createOrder({ productId: 'p_2', quantity: 2, name: 'Sam Okafor', email: 'sam@example.com', returnUrl: 'http://elsewhere.example.com' }, ORIGIN);
    assert.equal(r.order.status, 'unpaid');
    assert.equal(r.checkoutUrl, 'https://checkout.stripe.com/c/pay/cs_test_1');
    const form = new URLSearchParams(/** @type {any} */ (calls.find((c) => c.method === 'POST')).body);
    assert.equal(form.get('line_items[0][price_data][unit_amount]'), '1800');
    assert.equal(form.get('line_items[0][quantity]'), '2');
    assert.equal(form.get('line_items[0][price_data][product_data][name]'), 'Ceramic mug');
    assert.equal(form.get('metadata[order_id]'), r.order.id);
    assert.equal(form.get('success_url'), `${ORIGIN}/?order=${r.order.id}&paid=1`);
    assert.equal(form.get('cancel_url'), `${ORIGIN}/`);
    assert.equal((await kit.getOrder(r.order.id, r.orderToken)).order.status, 'paid');
  });
});

describe('Stripe webhooks', () => {
  async function unpaidBooking() {
    process.env.KIT_USE_CASE = 'marketplace';
    return kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: firstFreeSlot(kit) });
  }
  const completed = (/** @type {Record<string, string>} */ metadata, paymentStatus = 'paid') => JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: paymentStatus, metadata } } });

  it('marks the booking or order paid on checkout.session.completed with a good signature', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const { booking } = await unpaidBooking();
    let body = completed({ booking_id: booking.id }, 'unpaid');
    assert.deepEqual(kit.receiveStripeWebhook(body, stripe.sign(body, 'whsec_test')), { received: true });
    assert.equal(load().bookings.find((b) => b.id === booking.id)?.paymentStatus, 'unpaid');
    body = completed({ booking_id: booking.id });
    kit.receiveStripeWebhook(body, stripe.sign(body, 'whsec_test'));
    assert.equal(load().bookings.find((b) => b.id === booking.id)?.paymentStatus, 'paid');

    process.env.KIT_USE_CASE = 'live-shopping';
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    fakeStripe(false);
    const { order } = await kit.createOrder({ productId: 'p_1', name: 'Jo', email: 'jo@example.com' }, ORIGIN);
    body = completed({ order_id: order.id });
    kit.receiveStripeWebhook(body, `${stripe.sign(body, 'other').split(',')[0]},v1=deadbeef,${stripe.sign(body, 'whsec_test').split(',')[1]}`);
    assert.equal(load().orders[0].status, 'paid');
  });

  it('refuses bad, missing, stale and unsigned-by-us signatures with 400 and stores nothing', async () => {
    const { booking } = await unpaidBooking();
    const body = completed({ booking_id: booking.id });
    const refused = (/** @type {string | null} */ sig) => assert.throws(() => kit.receiveStripeWebhook(body, sig), (/** @type {any} */ e) => e.code === 'bad_signature' && e.status === 400);
    refused(stripe.sign(body, 'whsec_test')); // no STRIPE_WEBHOOK_SECRET: nothing is accepted
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    refused(null);
    refused('t=1,v1=bad');
    refused(stripe.sign(body, 'another-secret'));
    refused(stripe.sign(body, 'whsec_test', Math.floor(Date.now() / 1000) - 301));
    refused(stripe.sign(`${body} `, 'whsec_test'));
    assert.equal(load().bookings.find((b) => b.id === booking.id)?.paymentStatus, 'unpaid');
    assert.doesNotThrow(() => kit.receiveStripeWebhook(body, stripe.sign(body, 'whsec_test', Math.floor(Date.now() / 1000) - 299)));
  });
});

describe('silent observer', () => {
  it('is there only for use cases with observer', async () => {
    const session = kit.overview().upcoming[0].session;
    await rejectsWith(() => kit.hostObserve(session.id, 'Ada'), 'not_found', 404);
    process.env.KIT_USE_CASE = 'quality-review';
    await rejectsWith(() => kit.hostObserve('s_nope', 'Ada'), 'not_found', 404);
  });

  it('joins demo meetings as a visible guest with the ghost toolbar', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    fakeDemo();
    const session = kit.overview().upcoming[0].session;
    const { join } = await kit.hostObserve(session.id, undefined);
    assert.equal(join.role, 'observer');
    assert.equal(join.observerVisible, true);
    assert.equal(join.displayName, 'Quality reviewer (observer)');
    assert.deepEqual(join.conference.toolbar, kit.GHOST_TOOLBAR);
    assert.equal(join.conference.featureFlags['recording.enabled'], false);
    assert.equal(join.conference.featureFlags['chat.enabled'], undefined);
    const body = /** @type {any} */ (calls.at(-1)).body;
    assert.equal(body.role, 'guest');
    assert.equal(body.name, 'Quality reviewer (observer)');
    assert.deepEqual(body.ui_config.TOOLBAR_BUTTONS, kit.GHOST_TOOLBAR);
    assert.equal(body.ui_config.applyMeetingSettings, 'true');
  });
});
