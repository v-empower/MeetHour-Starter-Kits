// Both webhook signature checks on the raw body: Meet Hour (X-Signature) and Stripe (Stripe-Signature).
import { createHmac } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { stripeSignatureHeader, verifyStripeSignature } from '../src/kit/stripe.service';
import { sign, verifySignature } from '../src/kit/meethour.service';
import { book, createKit, type Kit } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset());

const events = () => (existsSync(kit.store) ? JSON.parse(readFileSync(kit.store, 'utf8')).events ?? [] : []);

describe('Meet Hour webhooks (X-Signature)', () => {
  it('signature = lowercase hex HMAC-SHA256 of the raw body', () => {
    const body = '{"a":1}';
    expect(sign(body, 's')).toBe(createHmac('sha256', 's').update(body).digest('hex'));
    expect(verifySignature(body, sign(body, 's').toUpperCase(), 's')).toBe(true);
    expect(verifySignature(body, sign(body, 's'), 'other')).toBe(false);
    expect(verifySignature(body, null, 's')).toBe(false);
    expect(verifySignature(body, 'abc', '')).toBe(false);
  });

  it('a signed event is stored and join_meeting marks the session live; demo secret is "demo-secret"', async () => {
    const host = await kit.host();
    const session = (await host.get('/api/kit/host/overview')).body.upcoming[0].session;
    // Give the session a meeting id (as a join would) by joining as host.
    const meetingId = (await host.post(`/api/kit/host/sessions/${session.id}/join`).send({})).body.join.meetingId;
    const raw = JSON.stringify({ event_type: 'join_meeting', event_id: 'e_42', timestamp: 1, data: { meeting_id: meetingId } });
    const r = await kit.api().post('/api/webhooks/meethour').set('Content-Type', 'application/json').set('X-Signature', sign(raw, 'demo-secret')).send(raw).expect(200);
    expect(r.body).toEqual({ ok: true });
    expect(events()).toEqual([expect.objectContaining({ id: 'e_42', type: 'join_meeting', meetingId, verified: true })]);
    const overview = (await host.get('/api/kit/host/overview')).body;
    expect(overview.events[0].id).toBe('e_42');
  });

  it('a bad or missing signature is 401 and nothing is stored', async () => {
    const raw = JSON.stringify({ event_type: 'join_meeting', data: {} });
    await kit.api().post('/api/webhooks/meethour').set('Content-Type', 'application/json').send(raw).expect(401);
    const bad = await kit.api().post('/api/webhooks/meethour').set('Content-Type', 'application/json').set('X-Signature', 'bad').send(raw).expect(401);
    expect(bad.body.error).toBe('bad_signature');
    // Signed over different bytes (the receiver checks the raw body, not re-encoded JSON).
    await kit.api().post('/api/webhooks/meethour').set('Content-Type', 'application/json').set('X-Signature', sign(JSON.stringify(JSON.parse(raw), null, 2), 'demo-secret')).send(raw).expect(401);
    expect(events()).toEqual([]);
  });

  it('MEETHOUR_WEBHOOK_SECRET replaces the demo secret', async () => {
    process.env.MEETHOUR_WEBHOOK_SECRET = 'whsec';
    const raw = '{"event_type":"exit_meeting","data":{"meeting_id":"M1"}}';
    await kit.api().post('/api/webhooks/meethour').set('Content-Type', 'application/json').set('X-Signature', sign(raw, 'demo-secret')).send(raw).expect(401);
    await kit.api().post('/api/webhooks/meethour').set('Content-Type', 'application/json').set('X-Signature', sign(raw, 'whsec')).send(raw).expect(200);
  });

  it('the host webhook test signs a sample event and posts it to the kit itself', async () => {
    const host = await kit.host();
    const r = await host.post('/api/kit/host/webhook-test').expect(200);
    expect(r.body.event).toMatchObject({ type: 'test', meetingId: 'TEST', verified: true });
  });
});

describe('Stripe webhooks (Stripe-Signature)', () => {
  it('checks t and v1 with the tolerance', () => {
    const raw = '{"x":1}';
    const now = 1_800_000_000;
    expect(verifyStripeSignature(raw, stripeSignatureHeader(raw, 'whsec', now), 'whsec', 300, now)).toBe(true);
    expect(verifyStripeSignature(raw, stripeSignatureHeader(raw, 'whsec', now - 301), 'whsec', 300, now)).toBe(false);
    expect(verifyStripeSignature(raw, stripeSignatureHeader(raw, 'other', now), 'whsec', 300, now)).toBe(false);
    expect(verifyStripeSignature(raw, `t=${now},v1=deadbeef,${stripeSignatureHeader(raw, 'whsec', now).split(',')[1]}`, 'whsec', 300, now)).toBe(true);
    expect(verifyStripeSignature(raw, 't=abc,v1=00', 'whsec', 300, now)).toBe(false);
    expect(verifyStripeSignature(raw, stripeSignatureHeader(raw, 'whsec', now), '', 300, now)).toBe(false);
  });

  it('checkout.session.completed and paid marks the booking paid; a bad signature is 400 and changes nothing', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const { booking, guestToken } = await book(kit);
    expect(booking.paymentStatus).toBe('unpaid');
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', metadata: { booking_id: booking.id } } } });
    const bad = await kit.api().post('/api/webhooks/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', 't=1,v1=bad').send(raw).expect(400);
    expect(bad.body.error).toBe('bad_signature');
    expect((await kit.api().get(`/api/kit/bookings/${booking.id}`).set('X-Booking-Token', guestToken)).body.booking.paymentStatus).toBe('unpaid');
    const ok = await kit.api().post('/api/webhooks/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', stripeSignatureHeader(raw, 'whsec_test')).send(raw).expect(200);
    expect(ok.body).toEqual({ received: true });
    const after = (await kit.api().get(`/api/kit/bookings/${booking.id}`).set('X-Booking-Token', guestToken)).body.booking;
    expect(after.paymentStatus).toBe('paid');
    expect(after.paidAt).toEqual(expect.any(String));
  });

  it('without STRIPE_WEBHOOK_SECRET every Stripe webhook is refused', async () => {
    const raw = '{"type":"checkout.session.completed"}';
    await kit.api().post('/api/webhooks/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', stripeSignatureHeader(raw, '')).send(raw).expect(400);
  });
});
