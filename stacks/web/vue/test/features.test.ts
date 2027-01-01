// Contract 1.1 "Use case features": payments (test payments and Stripe Checkout with the HTTP call faked), products and
// orders, the Stripe webhook, the silent observer, white-label, and the Meet Hour plan rule.
import { describe, expect, it } from 'vitest';
import { payments, useCase } from '../server/lib/kit';
import * as mh from '../server/lib/meethour';
import * as look from '../server/lib/conference';
import * as kit from '../server/lib/service';
import * as stripe from '../server/lib/stripe';
import { load } from '../server/lib/store';
import { calls, demoAnswer, fake, live, nextWeekday, useFreshKit } from './helpers';

useFreshKit();
const ORIGIN = 'http://localhost:5173';

/** Stripe answers: a new Checkout Session, and its payment status when read back. */
function fakeStripe(paid = false) {
  fake({
    'checkout/sessions/cs_test_1': { id: 'cs_test_1', payment_status: paid ? 'paid' : 'unpaid' },
    'checkout/sessions': { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' },
    'starter-kits/demo/token': demoAnswer,
  });
}

async function paidSessionBooking() {
  process.env.KIT_USE_CASE = 'paid-sessions';
  const s = kit.sessions().sessions[0];
  return kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
}

describe('paid bookings', () => {
  it('test payments: unpaid until paid, joining answers 402 before, then works', async () => {
    fake({ 'starter-kits/demo/token': demoAnswer });
    expect(payments()).toBeNull(); // telehealth takes none
    const { booking, guestToken } = await paidSessionBooking();
    expect(payments()).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    expect(booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'payment_required', status: 402 });
    await expect(kit.pay(booking.id, 'wrong', {}, ORIGIN)).rejects.toMatchObject({ status: 404 });
    const paid = await kit.pay(booking.id, guestToken, {}, ORIGIN);
    expect(paid.booking.paymentStatus).toBe('paid');
    expect('checkoutUrl' in paid).toBe(false);
    expect((await kit.pay(booking.id, guestToken, {}, ORIGIN)).booking.paymentStatus).toBe('paid'); // already paid: no new checkout
    expect((await kit.join(booking.id, guestToken)).join.role).toBe('guest');
    expect(calls.some((c) => c.url.includes('stripe.com'))).toBe(false);
  });

  it('KIT_PRICE and KIT_CURRENCY override the price; free use cases have paymentStatus none and nothing to pay', async () => {
    Object.assign(process.env, { KIT_USE_CASE: 'marketplace', KIT_PRICE: '9900', KIT_CURRENCY: 'eur' });
    expect(payments()).toMatchObject({ price: 9900, currency: 'EUR', label: 'Session' });
    process.env.KIT_USE_CASE = 'telehealth';
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Bo Lind', email: 'bo@example.com', startsAt: slot.startsAt });
    expect(booking.paymentStatus).toBe('none');
    expect(booking).not.toHaveProperty('amount');
    await expect(kit.pay(booking.id, guestToken, {}, ORIGIN)).rejects.toMatchObject({ code: 'no_payment', status: 409 });
  });

  it('demo sample bookings of paid use cases are paid (they hold their seats)', () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    expect(kit.overview().upcoming[0].bookings.every((b) => b.paymentStatus === 'paid')).toBe(true);
  });

  it('Stripe: a Checkout Session with the contract fields, back to the kit only; paid on return without a webhook', async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_x', KIT_PUBLIC_URL: ORIGIN });
    fakeStripe(false);
    const { booking, guestToken } = await paidSessionBooking();
    expect(payments()!.provider).toBe('stripe');
    const r = await kit.pay(booking.id, guestToken, { returnUrl: 'https://evil.example/steal' }, ORIGIN);
    expect(r.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    const call = calls.find((c) => c.url === 'https://api.stripe.com/v1/checkout/sessions')!;
    expect(call.headers.Authorization).toBe('Bearer sk_test_x');
    expect(call.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(call.body).toMatchObject({
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '2500', 'line_items[0][quantity]': '1',
      client_reference_id: booking.id, 'metadata[booking_id]': booking.id, customer_email: 'lena@example.com',
    });
    expect(call.body['line_items[0][price_data][product_data][name]']).toContain('Seat');
    expect(call.body.success_url.startsWith(`${ORIGIN}/visit/${booking.id}/waiting`)).toBe(true); // not the foreign returnUrl
    expect(call.body.success_url).toContain('paid=1');
    await kit.pay(booking.id, guestToken, { returnUrl: `${ORIGIN}/visit/${booking.id}/waiting?t=x` }, ORIGIN);
    expect(calls.at(-1)!.body.success_url).toBe(`${ORIGIN}/visit/${booking.id}/waiting?t=x`);
    expect(load().bookings.find((b) => b.id === booking.id)!.checkoutId).toBe('cs_test_1');
    expect((await kit.getBooking(booking.id, guestToken)).booking).not.toHaveProperty('checkoutId');
    expect((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus).toBe('unpaid');
    fakeStripe(true);
    expect((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus).toBe('paid');
  });
});

describe('orders and the Stripe webhook', () => {
  it('lists products and takes test orders; the order token protects the order', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const { products } = kit.products();
    expect(products.length).toBe(useCase().products!.length);
    expect(products[0]).toEqual({ id: 'p_1', name: 'Linen apron', description: 'Stonewashed linen, adjustable straps.', price: 3200, currency: 'USD', imageUrl: '' });
    await expect(kit.createOrder({ productId: 'nope', name: 'A', email: 'a@example.com' }, ORIGIN)).rejects.toMatchObject({ status: 404 });
    await expect(kit.createOrder({ productId: 'p_1', name: '', email: 'a@example.com' }, ORIGIN)).rejects.toMatchObject({ status: 422 });
    await expect(kit.createOrder({ productId: 'p_1', name: 'A', email: 'nope' }, ORIGIN)).rejects.toMatchObject({ status: 422 });
    const r = await kit.createOrder({ productId: 'p_1', quantity: 3, name: 'Jordan Reyes', email: 'Jordan@Example.com' }, ORIGIN);
    expect(r.order).toMatchObject({ productName: 'Linen apron', status: 'paid', quantity: 3, amount: 9600, currency: 'USD', buyerEmail: 'jordan@example.com' });
    expect(r.order).not.toHaveProperty('tokenHash');
    expect('checkoutUrl' in r).toBe(false);
    expect(load().orders![0].tokenHash).not.toBe(r.orderToken);
    await expect(kit.getOrder(r.order.id, 'wrong')).rejects.toMatchObject({ status: 404 });
    expect((await kit.getOrder(r.order.id, r.orderToken)).order.id).toBe(r.order.id);
    expect(kit.overview().orders[0].id).toBe(r.order.id);
    expect((await kit.createOrder({ productId: 'p_1', quantity: 99, name: 'A', email: 'a@example.com' }, ORIGIN)).order.quantity).toBe(10);
  });

  it('use cases without products sell nothing', async () => {
    expect(kit.products().products).toEqual([]);
    await expect(kit.createOrder({ productId: 'p_1', name: 'A', email: 'a@example.com' }, ORIGIN)).rejects.toMatchObject({ status: 404 });
  });

  it('Stripe order: price × quantity, and only a correctly signed checkout.session.completed marks it paid', async () => {
    Object.assign(process.env, { KIT_USE_CASE: 'fundraising', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test' });
    fakeStripe(false);
    const product = kit.products().products[0];
    const r = await kit.createOrder({ productId: product.id, quantity: 2, name: 'Sam Okafor', email: 'sam@example.com' }, ORIGIN);
    expect(r).toMatchObject({ order: { status: 'unpaid', amount: product.price * 2 }, checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    expect(calls.at(-1)!.body).toMatchObject({ 'line_items[0][price_data][unit_amount]': String(product.price), 'line_items[0][quantity]': '2', 'metadata[order_id]': r.order.id });
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', metadata: { order_id: r.order.id } } } });
    expect(() => kit.receiveStripeWebhook(raw, 't=1,v1=bad')).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => kit.receiveStripeWebhook(raw, null)).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => kit.receiveStripeWebhook(raw, stripe.stripeSignatureHeader(raw, 'whsec_test', Math.floor(Date.now() / 1000) - 301))).toThrow(); // too old
    expect(() => kit.receiveStripeWebhook(raw, stripe.stripeSignatureHeader(raw, 'other'))).toThrow();
    expect(load().orders![0].status).toBe('unpaid');
    expect(kit.receiveStripeWebhook(Buffer.from(raw), stripe.stripeSignatureHeader(raw, 'whsec_test'))).toEqual({ received: true });
    expect(load().orders![0].status).toBe('paid');
  });

  it('checks v1 = HMAC-SHA256 of "<t>.<raw body>" on the exact bytes, any v1 may match, and needs a secret', () => {
    const raw = '{ "type": "checkout.session.completed" }';
    const t = Math.floor(Date.now() / 1000);
    const header = stripe.stripeSignatureHeader(raw, 'whsec_test', t);
    expect(stripe.verifyStripeSignature(raw, header, 'whsec_test')).toBe(true);
    expect(stripe.verifyStripeSignature(Buffer.from(raw), `t=${t},v1=00,${header.split(',')[1]}`, 'whsec_test')).toBe(true);
    expect(stripe.verifyStripeSignature(JSON.stringify(JSON.parse(raw)), header, 'whsec_test')).toBe(false);
    expect(stripe.verifyStripeSignature(raw, header, '')).toBe(false);
  });
});

describe('silent observer', () => {
  it('demo: joins visibly as a guest with the read-only ghost buttons', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    fake({ 'starter-kits/demo/token': demoAnswer });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { session } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    const { join } = await kit.observe(session.id);
    expect(join).toMatchObject({ role: 'observer', observerVisible: true });
    expect(join.conference.toolbar).toEqual(kit.GHOST_TOOLBAR);
    expect(join.conference.featureFlags['recording.enabled']).toBe(false);
    expect(join.conference.featureFlags).not.toHaveProperty('chat.enabled');
    const demo = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(demo).toMatchObject({ role: 'guest', name: 'Quality reviewer (observer)' });
    expect(demo.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(demo.ui_config.applyMeetingSettings).toBe('true');
    await expect(kit.observe('nope')).rejects.toMatchObject({ status: 404 });
  });

  it('live: the meeting has ghost_owner and the observer is a moderator token for the account e-mail', async () => {
    live();
    process.env.KIT_USE_CASE = 'quality-review';
    fake({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHQ1', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'ghost-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { session } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    expect(calls.find((c) => c.url.includes('schedulemeeting'))!.body).toMatchObject({ ghost_owner: 1 });
    const { join } = await kit.observe(session.id, 'QA lead');
    expect(join).toMatchObject({ role: 'observer', observerVisible: false, jwt: 'ghost-jwt' });
    const body = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(body).toMatchObject({ app_user_id: 'observer', app_user_name: 'QA lead', app_user_email: 'owner@example.com', role: 'moderator', is_host: 1 });
    expect(body.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(body.contact_id).toBeUndefined();
  });

  it('other use cases have no observer', async () => {
    const s = kit.overview().upcoming[0].session;
    await expect(kit.observe(s.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('white-label and plans', () => {
  it('white-label meetings carry no Meet Hour branding and embed straight in', () => {
    process.env.KIT_USE_CASE = 'white-label';
    const s = look.settings();
    expect(s.ui).toMatchObject({ SHOW_MEET_HOUR_WATERMARK: 'false', SHOW_POWERED_BY: 'true', HIDE_DEEP_LINKING_LOGO: 'true', disablePrejoinFooter: 'true' });
    expect(s.meetingOptions).toContain('ENABLE_EMBEED_MEETING');
    expect(s.config.prejoinPageEnabled).toBe(false);
    expect(useCase().whiteLabel).toBe(true);
    expect(look.uiConfig(s).APP_NAME).toBeTruthy();
  });

  it('a Meet Hour 403 with code 1181 is a missing plan feature', () => {
    expect(new mh.MeetHourError('Upgrade', 403, 1181).planMissing).toBe(true);
    expect(new mh.MeetHourError('Nope', 403, 1004).planMissing).toBe(false);
  });
});
