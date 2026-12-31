// Payments (contract "Use case features" › Payments): paid bookings and orders, test payments without a Stripe key,
// Stripe Checkout over HTTPS with the call faked, and reading a booking or order asking Stripe whether it was paid.
import { readFileSync } from 'node:fs';
import { book, createKit, type Kit } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset({ KIT_USE_CASE: 'paid-sessions', KIT_PUBLIC_URL: 'http://localhost:3000' }));

describe('paid bookings, test payments', () => {
  it('config.payments says test payments and the price', async () => {
    const c = (await kit.api().get('/api/kit/config').expect(200)).body;
    expect(c.payments).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
  });

  it('a new booking is unpaid and holds its seat; join is 402 until paid; Pay marks it paid at once', async () => {
    const { booking, session, guestToken } = await book(kit);
    const t = { 'X-Booking-Token': guestToken };
    expect(booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    expect(session.seatsLeft).toBe(session.capacity - 4); // 3 sample bookings + this one
    const blocked = await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set(t).expect(402);
    expect(blocked.body).toEqual({ error: 'payment_required', message: 'Please pay to join.' });
    await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set({ 'X-Booking-Token': 'wrong' }).send({}).expect(404);
    const paid = await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set(t).send({}).expect(200);
    expect(paid.body.booking.paymentStatus).toBe('paid');
    expect(paid.body.checkoutUrl).toBeUndefined();
    // Already paid: the same answer, no new checkout.
    expect((await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set(t).send({}).expect(200)).body.booking.paymentStatus).toBe('paid');
    await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set(t).expect(200);
    expect(kit.http.to('stripe.com')).toHaveLength(0);
  });

  it('KIT_PRICE and KIT_CURRENCY override the use case price', async () => {
    Object.assign(process.env, { KIT_PRICE: '4900', KIT_CURRENCY: 'eur' });
    expect((await kit.api().get('/api/kit/config')).body.payments).toMatchObject({ price: 4900, currency: 'EUR' });
    expect((await book(kit)).booking).toMatchObject({ amount: 4900, currency: 'EUR' });
  });

  it('use cases without payments: paymentStatus none, no amount, pay is 409', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    expect((await kit.api().get('/api/kit/config')).body.payments).toBeNull();
    const { booking, guestToken } = await book(kit);
    expect(booking.paymentStatus).toBe('none');
    expect(booking.amount).toBeUndefined();
    expect((await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set('X-Booking-Token', guestToken).send({}).expect(409)).body.error).toBe('no_payment');
  });
});

describe('paid bookings, Stripe Checkout', () => {
  beforeEach(() => { process.env.STRIPE_SECRET_KEY = 'sk_test_123'; });

  it('creates a Checkout Session (form-encoded, Bearer key) and answers its url; the session id stays on the server', async () => {
    const { booking, guestToken } = await book(kit);
    const t = { 'X-Booking-Token': guestToken };
    const r = await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set(t).send({ returnUrl: 'http://localhost:3000/visit/x/waiting?checkout=1' }).expect(200);
    expect(r.body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(r.body.booking.paymentStatus).toBe('unpaid');
    expect(r.body.booking.checkoutId).toBeUndefined();
    const [call] = kit.http.to('/v1/checkout/sessions');
    expect(call.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(call.headers.Authorization).toBe('Bearer sk_test_123');
    expect(call.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(call.body).toMatchObject({
      mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '2500',
      'line_items[0][quantity]': '1', customer_email: 'jordan@example.com', client_reference_id: booking.id, 'metadata[booking_id]': booking.id,
      success_url: 'http://localhost:3000/visit/x/waiting?checkout=1', cancel_url: 'http://localhost:3000/visit/x/waiting?checkout=1',
    });
    expect(call.body['line_items[0][price_data][product_data][name]']).toMatch(/^Seat: /);
    expect(readFileSync(kit.store, 'utf8')).toContain(r.body.checkoutUrl.split('/').pop());
  });

  it('a returnUrl elsewhere is not used: the kit sends people back to its own page', async () => {
    const { booking, guestToken } = await book(kit);
    await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set('X-Booking-Token', guestToken).send({ returnUrl: 'https://evil.example/' }).expect(200);
    const [call] = kit.http.to('/v1/checkout/sessions');
    expect(call.body.success_url).toBe(`http://localhost:3000/visit/${booking.id}/waiting?t=${encodeURIComponent(guestToken)}&paid=1`);
    expect(call.body.cancel_url).toBe(`http://localhost:3000/visit/${booking.id}/waiting?t=${encodeURIComponent(guestToken)}`);
  });

  it('reading an unpaid booking asks Stripe and marks it paid when Stripe says so', async () => {
    const { booking, guestToken } = await book(kit);
    const t = { 'X-Booking-Token': guestToken };
    await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set(t).send({}).expect(200);
    expect((await kit.api().get(`/api/kit/bookings/${booking.id}`).set(t)).body.booking.paymentStatus).toBe('unpaid');
    kit.http.on(/\/v1\/checkout\/sessions\/cs_/, { json: { payment_status: 'paid' } });
    expect((await kit.api().get(`/api/kit/bookings/${booking.id}`).set(t)).body.booking.paymentStatus).toBe('paid');
  });

  it('a Stripe failure is 502 payment_provider', async () => {
    kit.http.on(/\/v1\/checkout\/sessions$/, { status: 400, json: { error: { message: 'Invalid API Key provided' } } });
    const { booking, guestToken } = await book(kit);
    const r = await kit.api().post(`/api/kit/bookings/${booking.id}/pay`).set('X-Booking-Token', guestToken).send({}).expect(502);
    expect(r.body).toEqual({ error: 'payment_provider', message: 'Invalid API Key provided' });
  });
});

describe('products and orders', () => {
  beforeEach(() => { process.env.KIT_USE_CASE = 'live-shopping'; });

  it('lists the products in the API shape; use cases without products list none', async () => {
    const r = await kit.api().get('/api/kit/products').expect(200);
    expect(r.body.products.length).toBeGreaterThan(0);
    for (const p of r.body.products) expect(Object.keys(p).sort()).toEqual(['currency', 'description', 'id', 'imageUrl', 'name', 'price']);
    expect((await kit.api().get('/api/kit/config')).body.payments).toMatchObject({ provider: 'test', mode: 'products', price: null });
    process.env.KIT_USE_CASE = 'telehealth';
    expect((await kit.api().get('/api/kit/products').expect(200)).body).toEqual({ products: [] });
  });

  it('a test order is paid at once (amount = price × quantity), readable with its token only, and the host sees it', async () => {
    const p = (await kit.api().get('/api/kit/products')).body.products[0];
    const r = await kit.api().post('/api/kit/orders').send({ productId: p.id, quantity: 3, name: 'Buyer', email: 'buyer@example.com' }).expect(201);
    expect(r.body.order).toMatchObject({ productId: p.id, productName: p.name, quantity: 3, amount: p.price * 3, currency: p.currency, buyerName: 'Buyer', buyerEmail: 'buyer@example.com', status: 'paid' });
    expect(r.body.order.tokenHash).toBeUndefined();
    expect(r.body.checkoutUrl).toBeUndefined();
    expect(readFileSync(kit.store, 'utf8')).not.toContain(r.body.orderToken);
    await kit.api().get(`/api/kit/orders/${r.body.order.id}`).set('X-Order-Token', 'wrong').expect(404);
    expect((await kit.api().get(`/api/kit/orders/${r.body.order.id}`).set('X-Order-Token', r.body.orderToken).expect(200)).body.order.id).toBe(r.body.order.id);
    const host = await kit.host();
    expect((await host.get('/api/kit/host/overview')).body.orders[0].id).toBe(r.body.order.id);
  });

  it('validates the product, quantity (1-10), name and e-mail', async () => {
    const p = (await kit.api().get('/api/kit/products')).body.products[0];
    expect((await kit.api().post('/api/kit/orders').send({ productId: 'nope', name: 'B', email: 'b@example.com' }).expect(404)).body.error).toBe('not_found');
    expect((await kit.api().post('/api/kit/orders').send({ productId: p.id, quantity: 99, name: 'B', email: 'b@example.com' }).expect(201)).body.order.quantity).toBe(10);
    expect((await kit.api().post('/api/kit/orders').send({ productId: p.id, quantity: -2, name: 'B', email: 'b@example.com' }).expect(201)).body.order.quantity).toBe(1);
    await kit.api().post('/api/kit/orders').send({ productId: p.id, name: '', email: 'b@example.com' }).expect(422);
    await kit.api().post('/api/kit/orders').send({ productId: p.id, name: 'B', email: 'nope' }).expect(422);
    process.env.KIT_USE_CASE = 'telehealth';
    await kit.api().post('/api/kit/orders').send({ productId: p.id, name: 'B', email: 'b@example.com' }).expect(404);
  });

  it('with Stripe: a Checkout Session for the order (unit amount × quantity), metadata order_id', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    const p = (await kit.api().get('/api/kit/products')).body.products[0];
    const r = await kit.api().post('/api/kit/orders').send({ productId: p.id, quantity: 2, name: 'B', email: 'b@example.com', returnUrl: 'http://localhost:3000/?checkout=order' }).expect(201);
    expect(r.body.order.status).toBe('unpaid');
    expect(r.body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const [call] = kit.http.to('/v1/checkout/sessions');
    expect(call.body).toMatchObject({ 'line_items[0][price_data][unit_amount]': String(p.price), 'line_items[0][quantity]': '2', 'metadata[order_id]': r.body.order.id, success_url: 'http://localhost:3000/?checkout=order' });
    kit.http.on(/\/v1\/checkout\/sessions\/cs_/, { json: { payment_status: 'paid' } });
    expect((await kit.api().get(`/api/kit/orders/${r.body.order.id}`).set('X-Order-Token', r.body.orderToken)).body.order.status).toBe('paid');
  });

  it('kit.config.json "products" replaces the use case list', async () => {
    kit.kitConfig({ products: [{ id: 'mug', name: 'Mug', price: 1200, currency: 'gbp' }, { id: 'free', name: 'Free', price: 0 }] });
    expect((await kit.api().get('/api/kit/products')).body.products).toEqual([{ id: 'mug', name: 'Mug', description: '', price: 1200, currency: 'GBP', imageUrl: '' }]);
  });
});
