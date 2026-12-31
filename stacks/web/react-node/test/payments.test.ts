import { describe, expect, it } from 'vitest';
import { payments } from '../server/lib/kit';
import * as mh from '../server/lib/meethour';
import * as kit from '../server/lib/service';
import { stripeSignatureHeader, verifyStripeSignature } from '../server/lib/stripe';
import { load } from '../server/lib/store';
import { calls, demoAnswer, fakeFetch, nextWeekday, setupKit, useKitConfig } from './helpers';

setupKit();
const ORIGIN = 'http://localhost:3000';

async function paidSessionBooking() {
  process.env.KIT_USE_CASE = 'paid-sessions';
  const s = kit.sessions().sessions[0];
  return kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', sessionId: s.id });
}

describe('payments: paid bookings', () => {
  it('describes the payments in the config, test payments without a Stripe key', () => {
    expect(payments()).toBeNull();
    process.env.KIT_USE_CASE = 'paid-sessions';
    expect(payments()).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    process.env.KIT_PRICE = '1999';
    process.env.KIT_CURRENCY = 'eur';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    expect(payments()).toMatchObject({ provider: 'stripe', price: 1999, currency: 'EUR' });
    process.env.KIT_USE_CASE = 'live-shopping';
    delete process.env.KIT_CURRENCY;
    expect(payments()).toMatchObject({ mode: 'products', price: null, currency: 'USD' });
  });

  it('holds the seat unpaid, refuses to join (402) until paid, then joins', async () => {
    fakeFetch({ 'demo/token': demoAnswer });
    const { booking, guestToken, session } = await paidSessionBooking();
    expect(booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    expect(session.seatsLeft).toBe(session.capacity - 4); // 3 sample guests (paid) + this one
    expect(load().bookings.filter((b) => b.paymentStatus === 'paid')).toHaveLength(3);
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'payment_required', status: 402 });
    await expect(kit.pay(booking.id, 'wrong', {}, ORIGIN)).rejects.toMatchObject({ status: 404 });
    const paid = await kit.pay(booking.id, guestToken, {}, ORIGIN);
    expect(paid.booking.paymentStatus).toBe('paid');
    expect(paid.booking.paidAt).toBeTruthy();
    expect('checkoutUrl' in paid).toBe(false);
    expect((await kit.pay(booking.id, guestToken, {}, ORIGIN)).booking.paymentStatus).toBe('paid'); // already paid: no new checkout
    expect((await kit.join(booking.id, guestToken)).join.role).toBe('guest');
  });

  it('has nothing to pay for bookings of use cases without payments', async () => {
    const slot = kit.slots(nextWeekday()).slots[0];
    const { booking, guestToken } = await kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt });
    expect(booking.paymentStatus).toBe('none');
    expect(booking).not.toHaveProperty('amount');
    await expect(kit.pay(booking.id, guestToken, {}, ORIGIN)).rejects.toMatchObject({ code: 'no_payment', status: 409 });
  });

  it('opens Stripe Checkout with a secret key, and asks Stripe when the guest comes back', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    process.env.KIT_PUBLIC_URL = 'https://kit.example.com';
    let status = 'unpaid';
    fakeFetch({
      'v1/checkout/sessions/cs_1': () => ({ id: 'cs_1', payment_status: status }),
      'v1/checkout/sessions': { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' },
    });
    const { booking, guestToken } = await paidSessionBooking();
    const r = await kit.pay(booking.id, guestToken, { returnUrl: 'https://kit.example.com.evil.example/x' }, ORIGIN);
    expect(r.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_1');
    const create = calls.find((c) => c.url === 'https://api.stripe.com/v1/checkout/sessions')!;
    expect(create.method).toBe('POST');
    expect(create.headers.Authorization).toBe('Bearer sk_test_123');
    expect(create.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const page = `https://kit.example.com/visit/${booking.id}/waiting?t=${encodeURIComponent(guestToken)}`;
    expect(create.body).toMatchObject({
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '2500',
      'line_items[0][quantity]': '1', customer_email: 'jordan@example.com', client_reference_id: booking.id, 'metadata[booking_id]': booking.id,
      success_url: `${page}&paid=1`, cancel_url: page, // not the foreign returnUrl
    });
    expect(create.body['line_items[0][price_data][product_data][name]']).toMatch(/^Seat: /);
    expect(load().bookings.find((b) => b.id === booking.id)!.checkoutId).toBe('cs_1');
    expect(r.booking).not.toHaveProperty('checkoutId'); // the Checkout Session id stays on the server
    expect((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus).toBe('unpaid');
    status = 'paid';
    expect((await kit.getBooking(booking.id, guestToken)).booking.paymentStatus).toBe('paid');
    // A return address on the kit's own public URL is used as it is.
    const second = await paidSessionBooking();
    await kit.pay(second.booking.id, second.guestToken, { returnUrl: 'https://kit.example.com/visit/x/waiting?back=1' }, ORIGIN);
    expect(calls.filter((c) => c.url.endsWith('/v1/checkout/sessions')).at(-1)!.body.success_url).toBe('https://kit.example.com/visit/x/waiting?back=1');
  });

  it('answers payment_provider (502) when Stripe refuses', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    fakeFetch({ 'v1/checkout/sessions': { error: { message: 'Invalid API Key provided' }, status: 401 } });
    const { booking, guestToken } = await paidSessionBooking();
    await expect(kit.pay(booking.id, guestToken, {}, ORIGIN)).rejects.toMatchObject({ message: 'Invalid API Key provided', status: 502 });
  });
});

describe('payments: products and orders', () => {
  it('lists the products and takes test orders (paid at once); quantity 1-10', async () => {
    expect(kit.products().products).toEqual([]);
    process.env.KIT_USE_CASE = 'live-shopping';
    const { products } = kit.products();
    expect(products.length).toBeGreaterThan(0);
    expect(products[0]).toEqual({ id: 'p_1', name: 'Linen apron', description: expect.any(String), price: 3200, currency: 'USD', imageUrl: '' });
    await expect(kit.createOrder({ productId: 'nope', name: 'Sam', email: 'sam@example.com' }, ORIGIN)).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(kit.createOrder({ productId: 'p_1', name: 'Sam', email: 'nope' }, ORIGIN)).rejects.toMatchObject({ code: 'invalid', status: 422 });
    await expect(kit.createOrder({ productId: 'p_1', name: ' ', email: 'sam@example.com' }, ORIGIN)).rejects.toMatchObject({ code: 'invalid' });
    const r = await kit.createOrder({ productId: 'p_1', quantity: 2, name: 'Sam Okafor', email: 'Sam@Example.com' }, ORIGIN);
    expect(r.order).toMatchObject({ productId: 'p_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Sam Okafor', buyerEmail: 'sam@example.com', status: 'paid' });
    expect(r.order.paidAt).toBeTruthy();
    expect('checkoutUrl' in r).toBe(false);
    expect(r.order).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(load())).not.toContain(r.orderToken);
    await expect(kit.getOrder(r.order.id, 'wrong')).rejects.toMatchObject({ status: 404 });
    expect((await kit.getOrder(r.order.id, r.orderToken)).order.id).toBe(r.order.id);
    expect(kit.overview().orders[0].id).toBe(r.order.id);
    expect((await kit.createOrder({ productId: 'p_1', quantity: 99, name: 'Sam', email: 'sam@example.com' }, ORIGIN)).order.quantity).toBe(10);
  });

  it('uses the products of kit.config.json', () => {
    useKitConfig({ useCase: 'fundraising', products: [{ id: 'x', name: 'Tree', price: 500, currency: 'eur', image: 'https://img.example/tree.jpg' }, { id: 'y', name: 'Free', price: 0, currency: 'EUR' }] });
    expect(kit.products().products).toEqual([{ id: 'x', name: 'Tree', description: '', price: 500, currency: 'EUR', imageUrl: 'https://img.example/tree.jpg' }]);
    expect(payments()).toMatchObject({ mode: 'products', currency: 'EUR' });
  });

  it('orders through Stripe Checkout with a secret key (quantity × price)', async () => {
    process.env.KIT_USE_CASE = 'fundraising';
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    fakeFetch({ 'v1/checkout/sessions': { id: 'cs_9', url: 'https://checkout.stripe.com/c/pay/cs_9' } });
    const r = await kit.createOrder({ productId: 'd_25', quantity: 3, name: 'Aiko Tanaka', email: 'aiko@example.com' }, ORIGIN);
    expect(r).toMatchObject({ checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_9', order: { status: 'unpaid', amount: 7500, paidAt: null } });
    expect(calls.at(-1)!.body).toMatchObject({ 'line_items[0][price_data][unit_amount]': '2500', 'line_items[0][quantity]': '3', 'metadata[order_id]': r.order.id,
      client_reference_id: r.order.id, success_url: `${ORIGIN}/?order=${r.order.id}&paid=1`, cancel_url: `${ORIGIN}/` });
  });
});

describe('Stripe webhook', () => {
  it('checks Stripe-Signature (t=,v1= HMAC of "t.body", within 300 s)', () => {
    const body = '{"type":"x"}';
    const now = Math.floor(Date.now() / 1000);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'whsec_1'), 'whsec_1')).toBe(true);
    expect(verifyStripeSignature(Buffer.from(body), stripeSignatureHeader(body, 'whsec_1'), 'whsec_1')).toBe(true);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'other'), 'whsec_1')).toBe(false);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'whsec_1', now - 301), 'whsec_1')).toBe(false);
    expect(verifyStripeSignature(body, null, 'whsec_1')).toBe(false);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'whsec_1'), '')).toBe(false);
    expect(verifyStripeSignature(body, `t=${now},v1=bad,${stripeSignatureHeader(body, 'whsec_1').split(',')[1]}`, 'whsec_1')).toBe(true);
  });

  it('marks the booking or order of a paid checkout.session.completed paid; bad signatures change nothing', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_1';
    fakeFetch({ 'v1/checkout/sessions': { id: 'cs_2', url: 'https://checkout.stripe.com/x' } });
    const { booking, guestToken } = await paidSessionBooking();
    await kit.pay(booking.id, guestToken, {}, ORIGIN);
    const event = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_2', payment_status: 'paid', metadata: { booking_id: booking.id } } } });
    expect(() => kit.receiveStripeWebhook(event, 't=1,v1=bad')).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => kit.receiveStripeWebhook(event, stripeSignatureHeader(event, 'whsec_1', Math.floor(Date.now() / 1000) - 3600))).toThrow(); // too old
    expect(load().bookings.find((b) => b.id === booking.id)!.paymentStatus).toBe('unpaid');
    expect(kit.receiveStripeWebhook(Buffer.from(event), stripeSignatureHeader(event, 'whsec_1'))).toEqual({ received: true });
    expect(load().bookings.find((b) => b.id === booking.id)!.paymentStatus).toBe('paid');
  });
});

describe('plans', () => {
  it('a Meet Hour 403 with code 1181 is a missing plan feature', () => {
    expect(new mh.MeetHourError('Upgrade', 403, 1181).planMissing).toBe(true);
    expect(new mh.MeetHourError('Upgrade', 403, '1181').planMissing).toBe(true);
    expect(new mh.MeetHourError('Nope', 403, 1004).planMissing).toBe(false);
  });
});
