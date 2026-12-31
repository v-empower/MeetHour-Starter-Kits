#!/usr/bin/env node
// A small kit server for the window tests (kit API 1.1, demo mode, test payments, in memory): enough of
// contract/kit-api.md for every screen of the app, for any theme × use case of kit/catalog.json. Not a kit backend:
// the real ones are the web stacks (stacks/web/*). Test-only extras: POST /__kit { theme, useCase } switches the kit
// and clears the data.
//   node e2e/kit-server.mjs 5033
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'kit/catalog.json'), 'utf8'));
const port = Number(process.argv[2] || process.env.PORT || 5033);
const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

let kit = { theme: 'clinic', useCase: 'telehealth' };
let db;
const reset = () => { db = { sessions: [], bookings: [], orders: [], tokens: new Map(), orderTokens: new Map(), n: 0 }; };
reset();

const id = (p) => `${p}_${(++db.n).toString(36)}`;
const theme = () => catalog.themes.find((t) => t.key === kit.theme) ?? catalog.themes[0];
const useCase = () => catalog.useCases[kit.useCase] ?? catalog.useCases.telehealth;
const base = () => `http://localhost:${port}`;
const payments = (u) => (u.payment ? { provider: 'test', mode: u.payment.mode, price: u.payment.mode === 'booking' ? u.payment.price : null, currency: u.payment.currency ?? u.products?.[0]?.currency ?? 'USD', label: u.payment.label ?? null } : null);
const products = (u) => (u.payment?.mode === 'products' ? (u.products ?? []).map((p) => ({ id: p.id, name: p.name, description: p.description ?? '', price: p.price, currency: p.currency, imageUrl: '' })) : []);

function seed() {
  const u = useCase();
  if (db.sessions.length || u.flow === 'one_to_one' || u.flow === 'queue') return;
  const start = new Date(Date.now() + 20 * 60_000);
  db.sessions.push({ id: id('s'), title: `Demo ${u.session.noun}`, kind: u.flow === 'webinar' ? 'webinar' : 'group', startsAt: start.toISOString(), durationMin: u.session.durationMin, capacity: u.session.capacity, status: 'scheduled', hasMeeting: false });
}
const seats = (s) => s.capacity - db.bookings.filter((b) => b.sessionId === s.id && b.status !== 'cancelled').length;
const sessionOut = (s) => ({ ...s, seatsLeft: seats(s) });

function joinAnswer(who, session, role) {
  const u = useCase();
  const observer = role === 'observer';
  return {
    domain: 'meethour.io', meetingId: `MHRTEST${session.id.replace(/\W/g, '').toUpperCase()}`, jwt: 'eyJhbGciOiJIUzI1NiJ9.e30.test', passcode: 'k3Q9xT2mPa',
    apiKey: '', displayName: observer ? `${who} (observer)` : who, role, demo: true, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js', apiBase: 'https://api.meethour.io',
    conference: { toolbar: observer ? GHOST : u.conference?.toolbar ?? [], config: observer ? {} : u.conference?.config ?? {}, featureFlags: {} },
    ...(observer ? { observerVisible: true } : {}),
  };
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const fail = (res, status, error, message, extra = {}) => send(res, status, { error, message, ...extra });

createServer(async (req, res) => {
  const url = new URL(req.url, base());
  const path = url.pathname;
  let body = {};
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return fail(res, 400, 'bad_json', 'Bad JSON'); }
  }
  const u = useCase();
  const t = theme();
  seed();
  const host = req.headers['x-host-code'] === 'demo';
  const guest = (bookingId) => {
    const b = db.bookings.find((x) => x.id === bookingId);
    return b && db.tokens.get(b.id) === req.headers['x-booking-token'] ? b : null;
  };

  if (req.method === 'POST' && path === '/__kit') {
    kit = { theme: body.theme || kit.theme, useCase: body.useCase || kit.useCase };
    reset();
    return send(res, 200, { ok: true, kit });
  }
  if (path.startsWith('/themes/')) {
    // A tiny JPEG stands in for the theme photo.
    res.writeHead(200, { 'content-type': 'image/jpeg' });
    return res.end(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64'));
  }
  if (path === '/api/kit/health') return send(res, 200, { ok: true, mode: 'demo', theme: t.key, useCase: u.key, version: '1.1' });
  if (path === '/api/kit/config') {
    return send(res, 200, { mode: 'demo', appName: t.name, theme: { ...t, photoUrl: `${base()}/${t.photo}` }, useCase: u, brand: null, conference: { domain: 'meethour.io' }, hostCodeHint: 'demo', payments: payments(u) });
  }
  if (path === '/api/kit/slots') {
    const date = url.searchParams.get('date');
    const slots = [];
    for (let h = 9; h < 17; h++) slots.push({ startsAt: `${date}T${String(h).padStart(2, '0')}:00:00.000Z`, available: !db.sessions.some((s) => s.startsAt === `${date}T${String(h).padStart(2, '0')}:00:00.000Z`) });
    return send(res, 200, { date, timezone: 'UTC', slots: slots.filter((s) => Date.parse(s.startsAt) > Date.now()) });
  }
  if (path === '/api/kit/sessions') return send(res, 200, { sessions: db.sessions.map(sessionOut) });
  if (path === '/api/kit/products') return send(res, 200, { products: products(u) });
  if (req.method === 'POST' && path === '/api/kit/bookings') {
    if (!body.name) return fail(res, 400, 'invalid', 'Name is required.');
    let session;
    if (u.flow === 'one_to_one') {
      if (!body.startsAt) return fail(res, 400, 'invalid', 'startsAt is required.');
      session = { id: id('s'), title: u.copy.book?.title ?? u.name, kind: 'slot', startsAt: body.startsAt, durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', hasMeeting: false };
      db.sessions.push(session);
    } else if (u.flow === 'queue') {
      session = { id: id('s'), title: u.name, kind: 'queue', startsAt: new Date().toISOString(), durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', hasMeeting: false };
      db.sessions.push(session);
    } else {
      session = db.sessions.find((s) => s.id === body.sessionId);
      if (!session) return fail(res, 404, 'not_found', 'No such session.');
      if (seats(session) <= 0) return fail(res, 409, 'full', 'This is full.');
    }
    const now = new Date().toISOString();
    const booking = {
      id: id('b'), sessionId: session.id, name: body.name, email: body.email ?? '', notes: body.notes ?? '', status: u.flow === 'queue' ? 'waiting' : 'booked',
      ...(u.payment?.mode === 'booking' ? { paymentStatus: 'unpaid', amount: u.payment.price, currency: u.payment.currency } : { paymentStatus: 'none' }),
      createdAt: now, updatedAt: now,
    };
    db.bookings.push(booking);
    const token = randomBytes(24).toString('base64url');
    db.tokens.set(booking.id, token);
    return send(res, 201, { booking, session: sessionOut(session), guestToken: token });
  }
  let m = path.match(/^\/api\/kit\/bookings\/([^/]+)(?:\/(checkin|join|pay))?$/);
  if (m) {
    const b = guest(m[1]);
    if (!b) return fail(res, 404, 'not_found', 'No such booking.');
    const s = db.sessions.find((x) => x.id === b.sessionId);
    if (!m[2]) return send(res, 200, { booking: b, session: sessionOut(s) });
    if (m[2] === 'checkin') { b.status = 'waiting'; return send(res, 200, { booking: b }); }
    if (m[2] === 'pay') { if (b.paymentStatus === 'unpaid') b.paymentStatus = 'paid'; return send(res, 200, { booking: b }); }
    if (b.paymentStatus === 'unpaid') return fail(res, 402, 'payment_required', 'Please pay to join.');
    if (u.admit && !['admitted', 'joined'].includes(b.status)) return fail(res, 409, 'not_admitted', 'Please wait to be let in.');
    b.status = 'joined';
    return send(res, 200, { join: joinAnswer(b.name, s, 'guest') });
  }
  if (req.method === 'POST' && path === '/api/kit/orders') {
    const p = products(u).find((x) => x.id === body.productId);
    if (!p) return fail(res, 404, 'not_found', 'No such product.');
    const q = Math.max(1, Math.min(10, Number(body.quantity) || 1));
    const now = new Date().toISOString();
    const order = { id: id('o'), productId: p.id, productName: p.name, quantity: q, amount: p.price * q, currency: p.currency, buyerName: body.name, buyerEmail: body.email, status: 'paid', createdAt: now, paidAt: now };
    db.orders.unshift(order);
    const token = randomBytes(24).toString('base64url');
    db.orderTokens.set(order.id, token);
    return send(res, 201, { order, orderToken: token });
  }
  m = path.match(/^\/api\/kit\/orders\/([^/]+)$/);
  if (m) {
    const o = db.orders.find((x) => x.id === m[1]);
    return o && db.orderTokens.get(o.id) === req.headers['x-order-token'] ? send(res, 200, { order: o }) : fail(res, 404, 'not_found', 'No such order.');
  }
  if (path === '/api/kit/host/login') return body.code === 'demo' ? send(res, 200, { ok: true }) : fail(res, 401, 'host_auth', 'Wrong host code.');
  if (path.startsWith('/api/kit/host/') && !host) return fail(res, 401, 'host_auth', 'Sign in with the host code.');
  if (path === '/api/kit/host/overview') {
    const waiting = db.bookings.filter((b) => b.status === 'waiting').map((b) => ({ booking: b, session: sessionOut(db.sessions.find((s) => s.id === b.sessionId)) }));
    const upcoming = db.sessions.map((s) => ({ session: sessionOut(s), bookings: db.bookings.filter((b) => b.sessionId === s.id) }));
    return send(res, 200, { waiting, upcoming, events: [], orders: db.orders.slice(0, 20), mode: 'demo' });
  }
  m = path.match(/^\/api\/kit\/host\/bookings\/([^/]+)\/admit$/);
  if (m) {
    const b = db.bookings.find((x) => x.id === m[1]);
    if (!b) return fail(res, 404, 'not_found', 'No such booking.');
    b.status = 'admitted';
    return send(res, 200, { booking: b });
  }
  m = path.match(/^\/api\/kit\/host\/sessions\/([^/]+)\/(join|observe)$/);
  if (m) {
    const s = db.sessions.find((x) => x.id === m[1]);
    if (!s) return fail(res, 404, 'not_found', 'No such session.');
    if (m[2] === 'observe' && !u.observer) return fail(res, 404, 'not_found', 'This kit has no silent observer.');
    return send(res, 200, { join: joinAnswer(m[2] === 'observe' ? 'Quality reviewer' : body.name || u.hostLabel, s, m[2] === 'observe' ? 'observer' : 'host') });
  }
  if (req.method === 'POST' && path === '/api/kit/host/sessions') {
    const s = { id: id('s'), title: body.title, kind: u.flow === 'webinar' ? 'webinar' : 'group', startsAt: body.startsAt, durationMin: body.durationMin, capacity: body.capacity, status: 'scheduled', hasMeeting: false };
    db.sessions.push(s);
    return send(res, 201, { session: sessionOut(s) });
  }
  return fail(res, 404, 'not_found', `No route ${req.method} ${path}`);
}).listen(port, '127.0.0.1', () => console.log(`kit server (window tests) on ${base()}`));
