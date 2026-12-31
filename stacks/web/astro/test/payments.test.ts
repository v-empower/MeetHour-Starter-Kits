// Payments (contract › Use case features › Payments): paid bookings with test payments and with Stripe Checkout (the
// HTTP call faked), marking paid by the Stripe webhook or by asking Stripe, and products and orders.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stripeSignatureHeader } from '../src/lib/server/stripe';
import { api, asHost, book, http, reset, useKit } from './helpers';

useKit();

const STRIPE = { STRIPE_SECRET_KEY: 'sk_test_kit', STRIPE_WEBHOOK_SECRET: 'whsec_kit', KIT_PUBLIC_URL: 'http://localhost:4321' };
const stripeEvent = (object: Record<string, unknown>) => JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', ...object } } });

describe('paid bookings: test payments', () => {
  it('says what it takes payments with', async () => {
    reset({ KIT_USE_CASE: 'paid-sessions' });
    expect((await api('GET', '/api/kit/config')).json.payments).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    reset({ KIT_USE_CASE: 'paid-sessions', KIT_PRICE: '1500', KIT_CURRENCY: 'eur' });
    expect((await api('GET', '/api/kit/config')).json.payments).toMatchObject({ price: 1500, currency: 'EUR' });
    reset({ KIT_USE_CASE: 'telehealth' });
    expect((await api('GET', '/api/kit/config')).json.payments).toBeNull();
  });
  it('holds the seat unpaid, refuses to join until paid, and pays at once', async () => {
    reset({ KIT_USE_CASE: 'paid-sessions' });
    const { booking, guestToken } = await book();
    expect(booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    const h = { 'X-Booking-Token': guestToken };
    const unpaid = await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, h);
    expect([unpaid.status, unpaid.json.error]).toEqual([402, 'payment_required']);
    expect((await api('POST', `/api/kit/bookings/${booking.id}/pay`, {}, { 'X-Booking-Token': 'wrong' })).status).toBe(404);
    const paid = await api('POST', `/api/kit/bookings/${booking.id}/pay`, {}, h);
    expect(paid.status).toBe(200);
    expect(paid.json.booking.paymentStatus).toBe('paid');
    expect(paid.json.checkoutUrl).toBeUndefined();
    expect(http.to('stripe.com')).toHaveLength(0);
    expect((await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, h)).status).toBe(200);
    expect((await api('POST', `/api/kit/bookings/${booking.id}/pay`, {}, h)).json.booking.paymentStatus).toBe('paid');
  });
  it('has nothing to pay for use cases without payments', async () => {
    const { booking, guestToken } = await book();
    const r = await api('POST', `/api/kit/bookings/${booking.id}/pay`, {}, { 'X-Booking-Token': guestToken });
    expect([r.status, r.json.error]).toEqual([409, 'no_payment']);
  });
});

describe('paid bookings: Stripe Checkout', () => {
  it('creates a Checkout Session over HTTPS and answers its URL', async () => {
    reset({ KIT_USE_CASE: 'marketplace', ...STRIPE });
    expect((await api('GET', '/api/kit/config')).json.payments.provider).toBe('stripe');
    const { booking, guestToken } = await book();
    const r = await api('POST', `/api/kit/bookings/${booking.id}/pay`, { returnUrl: 'https://evil.example.com/' }, { 'X-Booking-Token': guestToken });
    expect(r.status).toBe(200);
    expect(r.json.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(r.json.booking.paymentStatus).toBe('unpaid');
    expect(r.json.booking.checkoutId).toBeUndefined();
    const call = http.to('/v1/checkout/sessions')[0];
    expect(call.headers.Authorization).toBe('Bearer sk_test_kit');
    expect(call.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(call.body).toMatchObject({
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '4900', 'line_items[0][quantity]': '1',
      customer_email: 'jordan@example.com', client_reference_id: booking.id, 'metadata[booking_id]': booking.id,
    });
    expect(call.body['line_items[0][price_data][product_data][name]']).toMatch(/^Session: /);
    // returnUrl outside KIT_PUBLIC_URL: back to the kit's own page.
    expect(call.body.success_url).toBe(`http://localhost:4321/visit/${booking.id}/waiting?t=${encodeURIComponent(guestToken)}&paid=1`);
    expect(call.body.cancel_url).toBe(`http://localhost:4321/visit/${booking.id}/waiting?t=${encodeURIComponent(guestToken)}`);
  });
  it('keeps a returnUrl that points back at the kit', async () => {
    reset({ KIT_USE_CASE: 'marketplace', ...STRIPE });
    const { booking, guestToken } = await book();
    await api('POST', `/api/kit/bookings/${booking.id}/pay`, { returnUrl: 'http://localhost:4321/visit/x?checkout=1' }, { 'X-Booking-Token': guestToken });
    expect(http.to('/v1/checkout/sessions')[0].body.success_url).toBe('http://localhost:4321/visit/x?checkout=1');
  });
  it('marks the booking paid on a signed checkout.session.completed webhook', async () => {
    reset({ KIT_USE_CASE: 'marketplace', ...STRIPE });
    const { booking, guestToken } = await book();
    const raw = stripeEvent({ metadata: { booking_id: booking.id } });
    const bad = await api('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': 't=1,v1=bad' });
    expect(bad.status).toBe(400);
    const old = await api('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripeSignatureHeader(raw, 'whsec_kit', Math.floor(Date.now() / 1000) - 600) });
    expect(old.status).toBe(400);
    expect((await api('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': guestToken })).json.booking.paymentStatus).toBe('unpaid');
    const ok = await api('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripeSignatureHeader(raw, 'whsec_kit') });
    expect([ok.status, ok.json]).toEqual([200, { received: true }]);
    expect((await api('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': guestToken })).json.booking.paymentStatus).toBe('paid');
  });
  it('asks Stripe when an unpaid booking with a checkout is read (no webhook in local development)', async () => {
    reset({ KIT_USE_CASE: 'marketplace', ...STRIPE });
    const { booking, guestToken } = await book();
    await api('POST', `/api/kit/bookings/${booking.id}/pay`, {}, { 'X-Booking-Token': guestToken });
    expect(http.to('/v1/checkout/sessions')).toHaveLength(1);
    http.on(/\/v1\/checkout\/sessions\/cs_/, { json: { payment_status: 'paid' } });
    const r = await api('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': guestToken });
    expect(r.json.booking.paymentStatus).toBe('paid');
    expect(http.calls.at(-1)!.method).toBe('GET');
  });
  it('answers payment_provider when Stripe refuses', async () => {
    reset({ KIT_USE_CASE: 'marketplace', ...STRIPE });
    const { booking, guestToken } = await book();
    http.on(/checkout\/sessions/, { status: 400, json: { error: { message: 'Invalid API Key provided' } } });
    const r = await api('POST', `/api/kit/bookings/${booking.id}/pay`, {}, { 'X-Booking-Token': guestToken });
    expect([r.status, r.json.error, r.json.message]).toEqual([502, 'payment_provider', 'Invalid API Key provided']);
  });
});

describe('products and orders', () => {
  it('lists the use case\'s products in the API shape, and none for other use cases', async () => {
    expect((await api('GET', '/api/kit/products')).json.products).toEqual([]);
    reset({ KIT_USE_CASE: 'live-shopping' });
    const { products } = (await api('GET', '/api/kit/products')).json;
    expect(products.length).toBeGreaterThan(0);
    expect(Object.keys(products[0]).sort()).toEqual(['currency', 'description', 'id', 'imageUrl', 'name', 'price']);
    expect((await api('GET', '/api/kit/config')).json.payments).toMatchObject({ provider: 'test', mode: 'products', price: null });
  });
  it('kit.config.json products replace the list', async () => {
    const root = mkdtempSync(join(tmpdir(), 'kit-root-'));
    mkdirSync(join(root, 'kit'));
    writeFileSync(join(root, 'kit', 'catalog.json'), readFileSync(join(process.cwd(), 'kit', 'catalog.json')));
    writeFileSync(join(root, 'kit.config.json'), JSON.stringify({ theme: 'clinic', useCase: 'fundraising', products: [{ id: 'g_10', name: 'Give $10', price: 1000, currency: 'usd' }, { id: 'bad', name: 'No price' }] }));
    reset({ KIT_ROOT: root, KIT_USE_CASE: '' });
    expect((await api('GET', '/api/kit/products')).json.products).toEqual([{ id: 'g_10', name: 'Give $10', description: '', price: 1000, currency: 'USD', imageUrl: '' }]);
    rmSync(root, { recursive: true, force: true });
  });
  it('takes a test order, paid at once, readable with its token, seen by the host', async () => {
    reset({ KIT_USE_CASE: 'live-shopping' });
    const p0 = (await api('GET', '/api/kit/products')).json.products[0];
    expect((await api('POST', '/api/kit/orders', { productId: 'nope', name: 'Ana', email: 'ana@example.com' })).status).toBe(404);
    expect((await api('POST', '/api/kit/orders', { productId: p0.id, name: '', email: 'ana@example.com' })).status).toBe(422);
    const r = await api('POST', '/api/kit/orders', { productId: p0.id, quantity: 25, name: 'Ana', email: 'ana@example.com' });
    expect(r.status).toBe(201);
    expect(r.json.order).toMatchObject({ productId: p0.id, productName: p0.name, quantity: 10, amount: p0.price * 10, currency: p0.currency, status: 'paid', buyerName: 'Ana' });
    expect(r.json.checkoutUrl).toBeUndefined();
    expect(r.json.order.tokenHash).toBeUndefined();
    expect((await api('GET', `/api/kit/orders/${r.json.order.id}`, undefined, { 'X-Order-Token': 'wrong' })).status).toBe(404);
    expect((await api('GET', `/api/kit/orders/${r.json.order.id}`, undefined, { 'X-Order-Token': r.json.orderToken })).json.order.id).toBe(r.json.order.id);
    expect((await api('GET', '/api/kit/host/overview', undefined, asHost())).json.orders[0].id).toBe(r.json.order.id);
  });
  it('sends a Stripe order to Checkout and marks it paid by the webhook', async () => {
    reset({ KIT_USE_CASE: 'fundraising', ...STRIPE });
    const p0 = (await api('GET', '/api/kit/products')).json.products[0];
    const r = await api('POST', '/api/kit/orders', { productId: p0.id, quantity: 2, name: 'Ana', email: 'ana@example.com' });
    expect(r.json.order.status).toBe('unpaid');
    expect(r.json.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(http.to('/v1/checkout/sessions')[0].body).toMatchObject({ 'line_items[0][quantity]': '2', 'line_items[0][price_data][unit_amount]': String(p0.price), 'metadata[order_id]': r.json.order.id });
    const raw = stripeEvent({ metadata: { order_id: r.json.order.id } });
    await api('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripeSignatureHeader(raw, 'whsec_kit') });
    expect((await api('GET', `/api/kit/orders/${r.json.order.id}`, undefined, { 'X-Order-Token': r.json.orderToken })).json.order.status).toBe('paid');
  });
  it('orders never gate joining', async () => {
    reset({ KIT_USE_CASE: 'live-shopping' });
    const { booking, guestToken } = await book();
    expect(booking.paymentStatus).toBe('none');
    expect((await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken })).status).toBe(200);
  });
});
