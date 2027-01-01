import { describe, expect, it } from 'vitest';
import { calls, demoAnswer, fakeFetch, liveMode, startApi, withKitConfig } from './helpers';
import * as kit from '../src/server/service';
import * as mh from '../src/server/meethour';
import { payments, products } from '../src/server/kit';
import { stripeSignatureHeader, verifyStripeSignature } from '../src/server/stripe';
import { load } from '../src/server/store';

const ORIGIN = 'http://localhost:4200';
const stripeKeys = () => Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_123', STRIPE_WEBHOOK_SECRET: 'whsec_test' });

describe('payments: paid bookings (paid sessions, marketplace)', () => {
  it('shows the payments in the config: none, test, Stripe; KIT_PRICE / KIT_CURRENCY override the price', () => {
    expect(payments()).toBeNull();
    process.env['KIT_USE_CASE'] = 'paid-sessions';
    expect(payments()).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    Object.assign(process.env, { KIT_PRICE: '9900', KIT_CURRENCY: 'eur' });
    expect(payments()).toMatchObject({ price: 9900, currency: 'EUR' });
    stripeKeys();
    expect(payments()!.provider).toBe('stripe');
    process.env['KIT_USE_CASE'] = 'live-shopping';
    expect(payments()).toMatchObject({ provider: 'stripe', mode: 'products', price: null });
  });

  it('holds the seat unpaid, refuses to join until paid, and takes a test payment', async () => {
    process.env['KIT_USE_CASE'] = 'paid-sessions';
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const s = kit.sessions().sessions[0];
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    expect(r.booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    expect(r.session.seatsLeft).toBe(s.seatsLeft - 1);
    await expect(kit.join(r.booking.id, r.guestToken)).rejects.toMatchObject({ code: 'payment_required', status: 402, message: 'Please pay to join.' });
    await expect(kit.pay(r.booking.id, 'wrong', {}, ORIGIN)).rejects.toMatchObject({ code: 'not_found', status: 404 });
    const paid = await kit.pay(r.booking.id, r.guestToken, {}, ORIGIN);
    expect(paid.booking).toMatchObject({ paymentStatus: 'paid', paidAt: expect.any(String) });
    expect('checkoutUrl' in paid).toBe(false);
    expect((await kit.pay(r.booking.id, r.guestToken, {}, ORIGIN)).booking.paymentStatus).toBe('paid'); // already paid
    expect((await kit.join(r.booking.id, r.guestToken)).join.role).toBe('guest');
    expect(kit.overview().upcoming[0].bookings.slice(0, 3).every((b) => b.paymentStatus === 'paid')).toBe(true); // sample seats are paid
  });

  it('answers 409 no_payment for bookings of use cases without payments, which have paymentStatus none', async () => {
    process.env['KIT_USE_CASE'] = 'classroom';
    const r = await kit.createBooking({ name: 'Lena', email: 'lena@example.com', sessionId: kit.sessions().sessions[0].id });
    expect(r.booking.paymentStatus).toBe('none');
    expect(r.booking).not.toHaveProperty('amount');
    await expect(kit.pay(r.booking.id, r.guestToken, {}, ORIGIN)).rejects.toMatchObject({ code: 'no_payment', status: 409 });
  });

  it('opens Stripe Checkout with the contract fields and marks the booking paid when Stripe says so', async () => {
    process.env['KIT_USE_CASE'] = 'paid-sessions';
    stripeKeys();
    let paid = false;
    fakeFetch({
      'v1/checkout/sessions/cs_1': () => ({ id: 'cs_1', payment_status: paid ? 'paid' : 'unpaid' }),
      'v1/checkout/sessions': { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' },
    });
    const s = kit.sessions().sessions[0];
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    const out = await kit.pay(r.booking.id, r.guestToken, { returnUrl: 'https://evil.example.com/' }, ORIGIN);
    expect(out.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_1');
    const create = calls.find((c) => c.method === 'POST' && c.url === 'https://api.stripe.com/v1/checkout/sessions')!;
    expect(create.headers['Authorization']).toBe('Bearer sk_test_123');
    expect(create.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const page = `${ORIGIN}/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`;
    expect(create.body).toMatchObject({
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '2500', 'line_items[0][quantity]': '1',
      customer_email: 'lena@example.com', client_reference_id: r.booking.id, 'metadata[booking_id]': r.booking.id,
      success_url: `${page}&paid=1`, cancel_url: page,
    });
    expect(create.body['line_items[0][price_data][product_data][name]']).toBe(`Seat: ${s.title}`);
    expect(load().bookings.find((b) => b.id === r.booking.id)!.checkoutId).toBe('cs_1');
    expect(out.booking).not.toHaveProperty('checkoutId');
    // A returnUrl on the kit's own address is used as it is.
    await kit.pay(r.booking.id, r.guestToken, { returnUrl: `${ORIGIN}/visit/x?y=1` }, ORIGIN);
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body.success_url).toBe(`${ORIGIN}/visit/x?y=1`);
    // Without webhooks: reading the booking asks Stripe.
    expect((await kit.getBooking(r.booking.id, r.guestToken)).booking.paymentStatus).toBe('unpaid');
    paid = true;
    expect((await kit.getBooking(r.booking.id, r.guestToken)).booking.paymentStatus).toBe('paid');
  });
});

describe('payments: products and orders (live shopping, fundraising)', () => {
  it('lists products with the API shape; kit.config.json products replace the list', () => {
    expect(kit.products().products).toEqual([]);
    process.env['KIT_USE_CASE'] = 'live-shopping';
    const list = kit.products().products;
    expect(list).toHaveLength(4);
    expect(list[0]).toEqual({ id: 'p_1', name: 'Linen apron', description: 'Stonewashed linen, adjustable straps.', price: 3200, currency: 'USD', imageUrl: '' });
    withKitConfig({ theme: 'clinic', useCase: 'live-shopping', products: [{ id: 'x1', name: 'Tea', price: 900, currency: 'gbp', image: 'https://example.com/tea.jpg' }] });
    expect(products()).toHaveLength(1);
    expect(kit.products().products[0]).toEqual({ id: 'x1', name: 'Tea', description: '', price: 900, currency: 'GBP', imageUrl: 'https://example.com/tea.jpg' });
  });

  it('takes test orders: amount = price × quantity (1 to 10), a private order token, and the host sees them', async () => {
    process.env['KIT_USE_CASE'] = 'fundraising';
    await expect(kit.createOrder({ productId: 'nope', name: 'Jo', email: 'jo@example.com' }, ORIGIN)).rejects.toMatchObject({ code: 'not_found', status: 404 });
    const product = products()[0];
    await expect(kit.createOrder({ productId: product.id, name: '', email: 'jo@example.com' }, ORIGIN)).rejects.toMatchObject({ code: 'invalid', status: 422 });
    await expect(kit.createOrder({ productId: product.id, name: 'Jo', email: 'nope' }, ORIGIN)).rejects.toMatchObject({ code: 'invalid' });
    const r = await kit.createOrder({ productId: product.id, quantity: 3, name: 'Jo Doe', email: 'JO@example.com' }, ORIGIN);
    expect(r.order).toMatchObject({ productId: product.id, productName: product.name, quantity: 3, amount: product.price * 3, currency: product.currency, buyerName: 'Jo Doe', buyerEmail: 'jo@example.com', status: 'paid' });
    expect(r.order.paidAt).toBeTruthy();
    expect('checkoutUrl' in r).toBe(false);
    expect(r.order).not.toHaveProperty('tokenHash');
    expect(load().orders![0].tokenHash).not.toBe(r.orderToken);
    expect((await kit.createOrder({ productId: product.id, name: 'Jo', email: 'jo@example.com' }, ORIGIN)).order.quantity).toBe(1);
    expect((await kit.createOrder({ productId: product.id, quantity: 99, name: 'Jo', email: 'jo@example.com' }, ORIGIN)).order.quantity).toBe(10);
    await expect(kit.getOrder(r.order.id, 'wrong')).rejects.toMatchObject({ code: 'not_found', status: 404 });
    expect((await kit.getOrder(r.order.id, r.orderToken)).order.id).toBe(r.order.id);
    expect(kit.overview().orders.map((o) => o.id)).toContain(r.order.id);
  });

  it('sells nothing in use cases without products', async () => {
    process.env['KIT_USE_CASE'] = 'paid-sessions';
    await expect(kit.createOrder({ productId: 'p_1', name: 'Jo', email: 'jo@example.com' }, ORIGIN)).rejects.toMatchObject({ status: 404 });
  });

  it('opens Stripe Checkout for an order and marks it paid only from a correctly signed webhook', async () => {
    process.env['KIT_USE_CASE'] = 'live-shopping';
    stripeKeys();
    fakeFetch({ 'v1/checkout/sessions': { id: 'cs_9', url: 'https://checkout.stripe.com/c/pay/cs_9' } });
    const r = await kit.createOrder({ productId: 'p_2', quantity: 2, name: 'Jo', email: 'jo@example.com' }, ORIGIN);
    expect(r).toMatchObject({ checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_9', order: { status: 'unpaid', amount: 3600 } });
    expect(calls[0].body).toMatchObject({ 'line_items[0][price_data][unit_amount]': '1800', 'line_items[0][quantity]': '2', 'metadata[order_id]': r.order.id, client_reference_id: r.order.id,
      success_url: `${ORIGIN}/?order=${r.order.id}&paid=1`, cancel_url: `${ORIGIN}/` });
    const event = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_9', payment_status: 'paid', metadata: { order_id: r.order.id } } } });
    expect(() => kit.receiveStripeWebhook(event, 't=1,v1=bad')).toThrow(expect.objectContaining({ code: 'bad_signature', status: 400 }));
    expect(() => kit.receiveStripeWebhook(event, stripeSignatureHeader(event, 'whsec_test', Math.floor(Date.now() / 1000) - 3600))).toThrow();
    expect(() => kit.receiveStripeWebhook(event, stripeSignatureHeader(event, 'other'))).toThrow();
    expect(load().orders![0].status).toBe('unpaid');
    expect(kit.receiveStripeWebhook(event, stripeSignatureHeader(event, 'whsec_test'))).toEqual({ received: true });
    expect(load().orders![0].status).toBe('paid');
  });
});

describe('Stripe webhook signature', () => {
  it('checks v1 = HMAC-SHA256 of "<t>.<raw body>", in constant time, with t within 300 seconds', () => {
    const body = '{"type":"checkout.session.completed"}';
    const now = Math.floor(Date.now() / 1000);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'whsec'), 'whsec', 300, now)).toBe(true);
    expect(verifyStripeSignature(body + ' ', stripeSignatureHeader(body, 'whsec'), 'whsec', 300, now)).toBe(false);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'other'), 'whsec', 300, now)).toBe(false);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, 'whsec', now - 301), 'whsec', 300, now)).toBe(false);
    expect(verifyStripeSignature(body, `t=${now},v1=nope,${stripeSignatureHeader(body, 'whsec', now).split(',')[1]}`, 'whsec', 300, now)).toBe(true);
    expect(verifyStripeSignature(body, null, 'whsec')).toBe(false);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body, ''), '')).toBe(false);
  });

  it('answers 400 for a bad signature and 200 { received } for a good one over HTTP, on the raw body', async () => {
    process.env['KIT_USE_CASE'] = 'paid-sessions';
    process.env['STRIPE_WEBHOOK_SECRET'] = 'whsec_test';
    const s = kit.sessions().sessions[0];
    const r = await kit.createBooking({ name: 'Lena', email: 'lena@example.com', sessionId: s.id });
    const api = await startApi();
    try {
      const raw = `{ "type": "checkout.session.completed",  "data": { "object": { "payment_status": "paid", "metadata": { "booking_id": "${r.booking.id}" } } } }`;
      expect((await api.call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': 't=1,v1=bad' })).status).toBe(400);
      expect((await api.call('POST', '/api/webhooks/stripe', raw)).status).toBe(400);
      const ok = await api.call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripeSignatureHeader(raw, 'whsec_test') });
      expect(ok.status).toBe(200);
      expect(ok.json).toEqual({ received: true });
      expect(load().bookings.find((b) => b.id === r.booking.id)!.paymentStatus).toBe('paid');
    } finally {
      await api.close();
    }
  });

  it('answers Stripe failures with 502 payment_provider', async () => {
    process.env['KIT_USE_CASE'] = 'live-shopping';
    stripeKeys();
    fakeFetch({ 'v1/checkout/sessions': { status: 401, error: { message: 'Invalid API Key provided' } } });
    const api = await startApi();
    try {
      const r = await api.call('POST', '/api/kit/orders', { productId: 'p_1', name: 'Jo', email: 'jo@example.com' });
      expect(r.status).toBe(502);
      expect(r.json).toEqual({ error: 'payment_provider', message: 'Invalid API Key provided' });
    } finally {
      await api.close();
    }
  });
});

describe('live mode payments and plans', () => {
  it('still takes test payments when Stripe is not set up', async () => {
    liveMode();
    process.env['KIT_USE_CASE'] = 'live-shopping';
    const r = await kit.createOrder({ productId: 'p_3', name: 'Jo', email: 'jo@example.com' }, ORIGIN);
    expect(r.order.status).toBe('paid');
  });

  it('knows a Meet Hour 403 with code 1181 is a missing plan feature', () => {
    expect(new mh.MeetHourError('Upgrade', 403, 1181).planMissing).toBe(true);
    expect(new mh.MeetHourError('Upgrade', 403, '1181').planMissing).toBe(true);
    expect(new mh.MeetHourError('Nope', 403, 1004).planMissing).toBe(false);
  });
});
