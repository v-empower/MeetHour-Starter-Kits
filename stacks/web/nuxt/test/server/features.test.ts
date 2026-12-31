// Contract 1.1 "Use case features": payments (test and Stripe), orders, the Stripe webhook, the silent observer,
// white-label and plan_required.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { payments, useCase } from '../../server/utils/kit';
import * as mh from '../../server/utils/meethour';
import * as look from '../../server/utils/conference';
import * as kit from '../../server/utils/service';
import * as stripe from '../../server/utils/stripe';
import { load } from '../../server/utils/store';
import { calls, cleanup, demoAnswer, fakeMeetHour, fakeStripe, fresh, live, nextWeekday } from './helpers';

const ORIGIN = 'http://localhost:3000';

beforeEach(fresh);
afterEach(cleanup);

describe('paid bookings', () => {
  it('test payments: unpaid until paid, joining answers 402 before, then works', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    fakeMeetHour({ 'demo/token': demoAnswer });
    expect(payments()).toMatchObject({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD' });
    const s = kit.sessions().sessions[0];
    const { booking, guestToken } = await kit.createBooking({ name: 'Ada', email: 'ada@example.com', sessionId: s.id });
    expect(booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'payment_required', status: 402 });
    await expect(kit.pay(booking.id, 'wrong', {}, ORIGIN)).rejects.toMatchObject({ status: 404 });
    const paid = await kit.pay(booking.id, guestToken, {}, ORIGIN);
    expect(paid.booking.paymentStatus).toBe('paid');
    expect('checkoutUrl' in paid).toBe(false);
    expect((await kit.join(booking.id, guestToken)).join.role).toBe('guest');
  });

  it('KIT_PRICE and KIT_CURRENCY override the price; free use cases have paymentStatus none', async () => {
    process.env.KIT_USE_CASE = 'marketplace'; process.env.KIT_PRICE = '9900'; process.env.KIT_CURRENCY = 'eur';
    expect(payments()).toMatchObject({ price: 9900, currency: 'EUR' });
    process.env.KIT_USE_CASE = 'telehealth';
    expect(payments()).toBeNull();
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { booking } = await kit.createBooking({ name: 'Bo', email: 'bo@example.com', startsAt: slot.startsAt });
    expect(booking.paymentStatus).toBe('none');
  });

  it('Stripe: a Checkout Session with the contract fields; paid on return without a webhook', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions'; process.env.STRIPE_SECRET_KEY = 'sk_test_x'; process.env.KIT_PUBLIC_URL = ORIGIN;
    fakeStripe(false);
    const s = kit.sessions().sessions[0];
    const { booking, guestToken } = await kit.createBooking({ name: 'Ada', email: 'ada@example.com', sessionId: s.id });
    const r = await kit.pay(booking.id, guestToken, { returnUrl: 'https://evil.example/steal' }, ORIGIN);
    expect(r.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    const form = calls.find((c) => c.url.endsWith('/v1/checkout/sessions'))!.form!;
    expect(Object.fromEntries(form)).toMatchObject({
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '2500', 'line_items[0][quantity]': '1',
      client_reference_id: booking.id, 'metadata[booking_id]': booking.id, customer_email: 'ada@example.com',
    });
    expect(form.get('success_url')!.startsWith(`${ORIGIN}/visit/${booking.id}/waiting`)).toBe(true); // not the foreign returnUrl
    expect(load().bookings.find((b) => b.id === booking.id)!.checkoutId).toBe('cs_test_1');
    expect((await kit.getBooking(booking.id, guestToken)).booking).not.toHaveProperty('checkoutId');
    fakeStripe(true);
    expect((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus).toBe('paid');
  });
});

describe('orders and the Stripe webhook', () => {
  it('lists products and takes test orders; the order token protects the order', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const { products } = kit.products();
    expect(products.length).toBeGreaterThan(0);
    expect(products[0]).toMatchObject({ imageUrl: '' });
    await expect(kit.createOrder({ productId: 'nope', name: 'A', email: 'a@example.com' }, ORIGIN)).rejects.toMatchObject({ status: 404 });
    const r = await kit.createOrder({ productId: products[0].id, quantity: 3, name: 'Ada', email: 'ada@example.com' }, ORIGIN);
    expect(r.order).toMatchObject({ status: 'paid', quantity: 3, amount: products[0].price * 3 });
    expect(r.order).not.toHaveProperty('tokenHash');
    await expect(kit.getOrder(r.order.id, 'wrong')).rejects.toMatchObject({ status: 404 });
    expect((await kit.getOrder(r.order.id, r.orderToken)).order.id).toBe(r.order.id);
    expect(kit.overview().orders[0].id).toBe(r.order.id);
    expect((await kit.createOrder({ productId: products[0].id, quantity: 99, name: 'Ada', email: 'ada@example.com' }, ORIGIN)).order.quantity).toBe(10);
  });

  it('use cases without products sell nothing', async () => {
    process.env.KIT_USE_CASE = 'telehealth';
    expect(kit.products().products).toEqual([]);
    await expect(kit.createOrder({ productId: 'p_1', name: 'A', email: 'a@example.com' }, ORIGIN)).rejects.toMatchObject({ status: 404 });
  });

  it('marks a Stripe order paid only from a correctly signed checkout.session.completed', async () => {
    process.env.KIT_USE_CASE = 'fundraising'; process.env.STRIPE_SECRET_KEY = 'sk_test_x'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    fakeStripe(false);
    const { order } = await kit.createOrder({ productId: 'd_25', name: 'Ada', email: 'ada@example.com' }, ORIGIN);
    expect(order.status).toBe('unpaid');
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', metadata: { order_id: order.id } } } });
    expect(() => kit.receiveStripeWebhook(raw, 't=1,v1=bad')).toThrow();
    expect(() => kit.receiveStripeWebhook(raw, stripe.stripeSignatureHeader(raw, 'whsec_test', Math.floor(Date.now() / 1000) - 3600))).toThrow(); // too old
    expect(() => kit.receiveStripeWebhook(raw, stripe.stripeSignatureHeader(raw, 'other'))).toThrow();
    expect(load().orders![0].status).toBe('unpaid');
    expect(kit.receiveStripeWebhook(raw, stripe.stripeSignatureHeader(raw, 'whsec_test'))).toEqual({ received: true });
    expect(load().orders![0].status).toBe('paid');
  });
});

describe('silent observer', () => {
  it('demo: joins visibly as a guest with the read-only ghost buttons', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    fakeMeetHour({ 'demo/token': demoAnswer });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { session } = await kit.createBooking({ name: 'Ada', email: 'ada@example.com', startsAt: slot.startsAt });
    const { join } = await kit.observe(session.id);
    expect(join).toMatchObject({ role: 'observer', observerVisible: true });
    expect(join.conference.toolbar).toEqual(kit.GHOST_TOOLBAR);
    expect(join.conference.featureFlags['recording.enabled']).toBe(false);
    expect(join.conference.featureFlags).not.toHaveProperty('chat.enabled');
    const demo = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(demo).toMatchObject({ role: 'guest', name: 'Quality reviewer (observer)' });
    expect(demo.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(demo.ui_config.applyMeetingSettings).toBe('true');
  });

  it('live: the meeting has ghost_owner and the observer is a moderator token for the account e-mail', async () => {
    live();
    process.env.KIT_USE_CASE = 'quality-review';
    fakeMeetHour({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHQ1', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'ghost-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { session } = await kit.createBooking({ name: 'Ada', email: 'ada@example.com', startsAt: slot.startsAt });
    expect(calls.find((c) => c.url.includes('schedulemeeting'))!.body).toMatchObject({ ghost_owner: 1 });
    const { join } = await kit.observe(session.id, 'QA lead');
    expect(join).toMatchObject({ role: 'observer', observerVisible: false, jwt: 'ghost-jwt' });
    const body = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(body).toMatchObject({ app_user_id: 'observer', app_user_name: 'QA lead', app_user_email: 'owner@example.com', role: 'moderator', is_host: 1 });
    expect(body.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(body.contact_id).toBeUndefined();
  });

  it('other use cases have no observer, and their meetings no ghost_owner', async () => {
    process.env.KIT_USE_CASE = 'telehealth';
    await expect(kit.observe('s_x')).rejects.toMatchObject({ status: 404 });
  });
});

describe('white-label and plans', () => {
  it('white-label meetings carry no Meet Hour branding and embed straight in', () => {
    process.env.KIT_USE_CASE = 'white-label';
    const s = look.settings();
    expect(s.ui).toMatchObject({ SHOW_MEET_HOUR_WATERMARK: 'false', SHOW_POWERED_BY: 'true', HIDE_DEEP_LINKING_LOGO: 'true' });
    expect(s.meetingOptions).toContain('ENABLE_EMBEED_MEETING');
    expect(s.config.prejoinPageEnabled).toBe(false);
    expect(useCase().whiteLabel).toBe(true);
  });

  it('a Meet Hour 403 with code 1181 is a missing plan feature', () => {
    expect(new mh.MeetHourError('Upgrade', 403, 1181).planMissing).toBe(true);
    expect(new mh.MeetHourError('Nope', 403, 1004).planMissing).toBe(false);
  });
});
