// A small stand-in for the kit's web backend (contract/kit-api.md 1.1, demo mode, test payments) for the window tests:
// the real routes and answers in memory, for one theme and use case at a time (POST /__kit { theme, useCase } resets
// it). Joins answer like the demo service (a 10-minute demo room on meethour.io); the tests replace the Meet Hour
// External API script with a recorder, so no meeting is opened.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];
const HOST_CODE = 'demo';

export function startKitServer({ port, appDir }) {
  const catalog = JSON.parse(readFileSync(join(appDir, 'kit', 'catalog.json'), 'utf8'));
  let kit;
  const reset = ({ theme = 'clinic', useCase = 'telehealth' } = {}) => {
    const t = catalog.themes.find((x) => x.key === theme) ?? catalog.themes[0];
    const u = catalog.useCases[useCase];
    kit = { theme: t, useCase: u, sessions: [], bookings: [], orders: [], tokens: new Map(), orderTokens: new Map(), events: [], room: null };
    // Classes and webinars have a timetable: two upcoming sessions.
    if (u.flow === 'group' || u.flow === 'webinar') {
      for (const [i, hours] of [[1, 2], [2, 26]]) {
        kit.sessions.push(session({ title: `${u.session.noun.charAt(0).toUpperCase()}${u.session.noun.slice(1)} ${i}`, startsAt: new Date(Date.now() + hours * 3600_000).toISOString(), kind: u.flow }));
      }
    }
  };
  const id = (p) => `${p}_${randomBytes(4).toString('hex')}`;
  function session(over) {
    const u = kit.useCase;
    return { id: id('s'), title: 'Video visit', kind: 'slot', startsAt: new Date().toISOString(), durationMin: u.session.durationMin, capacity: u.session.capacity, seatsLeft: u.session.capacity, status: 'scheduled', hasMeeting: false, ...over };
  }
  const seats = (s) => s.capacity - kit.bookings.filter((b) => b.sessionId === s.id && b.status !== 'cancelled').length;
  const pub = (s) => ({ ...s, seatsLeft: seats(s) });
  const payment = () => kit.useCase.payment ?? null;
  const payments = () => {
    const p = payment();
    if (!p) return null;
    return { provider: 'test', mode: p.mode, price: p.mode === 'booking' ? p.price : null, currency: p.currency ?? kit.useCase.products?.[0]?.currency ?? 'USD', label: p.label ?? null };
  };
  const products = () => (payment()?.mode === 'products' ? (kit.useCase.products ?? []).map((p) => ({ id: p.id, name: p.name, description: p.description ?? '', price: p.price, currency: p.currency, imageUrl: '' })) : []);
  const now = () => new Date().toISOString();

  function joinAnswer(role, name, s) {
    if (!kit.room || kit.room.expires < Date.now()) kit.room = { id: `KitTest${Date.now().toString(36)}`, expires: Date.now() + 10 * 60_000 };
    const observer = role === 'observer';
    const conf = kit.useCase.conference ?? { toolbar: [], config: {} };
    const toolbar = observer ? GHOST : conf.toolbar;
    const flags = Object.fromEntries([['recording.enabled', 'recording'], ['live-streaming.enabled', 'livestreaming'], ['tile-view.enabled', 'tileview'], ['invite.enabled', 'invite'], ['video-share.enabled', 'sharedvideo']].map(([f, b]) => [f, toolbar.includes(b)]));
    s.hasMeeting = true;
    return {
      domain: 'meethour.io', meetingId: kit.room.id, jwt: `eyJ.${role}.stand-in`, passcode: '', apiKey: 'test-api-key',
      displayName: observer ? `${name} (observer)` : name, role: observer ? 'guest' : role, demo: true, expiresAt: new Date(kit.room.expires).toISOString(),
      scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js', apiBase: 'https://api.meethour.io',
      conference: { toolbar, config: conf.config ?? {}, featureFlags: { ...flags, 'chat.enabled': true, 'prejoinpage.enabled': conf.config?.prejoinPageEnabled !== false } },
      joinUrl: `https://meethour.io/${kit.room.id}`,
      ...(observer ? { observerVisible: true } : {}),
    };
  }

  reset();
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { /* empty */ }
      const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      const fail = (status, error, message, extra = {}) => send(status, { error, message, ...extra });
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const path = url.pathname;
      const m = (re) => path.match(re);
      const u = kit.useCase;
      const isHost = () => req.headers['x-host-code'] === HOST_CODE;
      const guestBooking = (bid) => {
        const b = kit.bookings.find((x) => x.id === bid);
        if (!b) return [null, () => fail(404, 'not_found', 'No such booking.')];
        if (kit.tokens.get(bid) !== req.headers['x-booking-token']) return [null, () => fail(401, 'booking_auth', 'Wrong booking token.')];
        return [b, null];
      };
      const sessionOf = (b) => kit.sessions.find((s) => s.id === b.sessionId);
      let mm;

      if (path === '/__kit' && req.method === 'POST') { reset(body); return send(200, { ok: true }); }
      if (path === '/__admit' && req.method === 'POST') {
        const b = kit.bookings.find((x) => x.id === body.id) ?? kit.bookings.at(-1);
        if (b) b.status = 'admitted';
        return send(200, { booking: b ?? null });
      }
      if (path === '/api/kit/health') return send(200, { ok: true, mode: 'demo', theme: kit.theme.key, useCase: u.key, version: '1.1.0' });
      if (path === '/api/kit/config') {
        return send(200, { mode: 'demo', appName: kit.theme.name, theme: { ...kit.theme, photoUrl: `http://127.0.0.1:${port}/${kit.theme.photo}` }, useCase: u, brand: null, conference: { domain: 'meethour.io' }, hostCodeHint: HOST_CODE, payments: payments() });
      }
      if (path === '/api/kit/slots') {
        const date = url.searchParams.get('date');
        const slots = [];
        for (let h = 9; h < 17; h += 1) {
          const startsAt = new Date(`${date}T${String(h).padStart(2, '0')}:00:00Z`);
          if (startsAt.getTime() > Date.now()) slots.push({ startsAt: startsAt.toISOString(), available: !kit.sessions.some((s) => s.startsAt === startsAt.toISOString()) });
        }
        return send(200, { date, timezone: 'UTC', slots });
      }
      if (path === '/api/kit/sessions') return send(200, { sessions: kit.sessions.filter((s) => s.kind === u.flow).map(pub) });
      if (path === '/api/kit/products') return send(200, { products: products() });
      if (path === '/api/kit/bookings' && req.method === 'POST') {
        if (!body.name) return fail(422, 'invalid', 'Please enter your name.');
        let s;
        if (u.flow === 'one_to_one') {
          if (!body.startsAt) return fail(422, 'invalid', 'Pick a time.');
          s = session({ startsAt: body.startsAt, capacity: 1, kind: 'slot' });
          kit.sessions.push(s);
        } else if (u.flow === 'queue') {
          s = session({ title: 'Queue call', kind: 'queue', capacity: 1 });
          kit.sessions.push(s);
        } else {
          s = kit.sessions.find((x) => x.id === body.sessionId);
          if (!s) return fail(404, 'not_found', 'No such session.');
          if (seats(s) <= 0) return fail(409, 'full', 'This session is full.');
        }
        const p = payment();
        const b = {
          id: id('b'), sessionId: s.id, name: body.name, email: body.email ?? '', notes: body.notes ?? '', status: u.flow === 'queue' ? 'waiting' : 'booked',
          ...(p?.mode === 'booking' ? { paymentStatus: 'unpaid', amount: p.price, currency: p.currency } : { paymentStatus: 'none' }),
          createdAt: now(), updatedAt: now(),
        };
        const token = randomBytes(24).toString('base64url');
        kit.bookings.push(b);
        kit.tokens.set(b.id, token);
        return send(201, { booking: b, session: pub(s), guestToken: token });
      }
      if ((mm = m(/^\/api\/kit\/bookings\/([^/]+)(?:\/(checkin|join|pay))?$/))) {
        const [b, err] = guestBooking(decodeURIComponent(mm[1]));
        if (err) return err();
        const s = sessionOf(b);
        if (!mm[2]) return send(200, { booking: b, session: pub(s) });
        if (mm[2] === 'checkin') { if (b.status === 'booked') b.status = 'waiting'; b.updatedAt = now(); return send(200, { booking: b }); }
        if (mm[2] === 'pay') {
          if (b.paymentStatus !== 'unpaid') return send(200, { booking: b });
          b.paymentStatus = 'paid';
          b.updatedAt = now();
          return send(200, { booking: b });
        }
        if (b.paymentStatus === 'unpaid') return fail(402, 'payment_required', 'Please pay to join.');
        if (u.admit && !['admitted', 'joined'].includes(b.status)) return fail(409, 'not_admitted', 'Wait to be let in.');
        b.status = 'joined';
        return send(200, { join: joinAnswer('guest', b.name, s) });
      }
      if (path === '/api/kit/orders' && req.method === 'POST') {
        const p = products().find((x) => x.id === body.productId);
        if (!p) return fail(404, 'not_found', 'No such product.');
        const quantity = Math.max(1, Math.min(10, Number(body.quantity) || 1));
        const o = { id: id('o'), productId: p.id, productName: p.name, quantity, amount: p.price * quantity, currency: p.currency, buyerName: body.name, buyerEmail: body.email, status: 'paid', createdAt: now(), paidAt: now() };
        const token = randomBytes(24).toString('base64url');
        kit.orders.unshift(o);
        kit.orderTokens.set(o.id, token);
        return send(201, { order: o, orderToken: token });
      }
      if ((mm = m(/^\/api\/kit\/orders\/([^/]+)$/))) {
        const o = kit.orders.find((x) => x.id === decodeURIComponent(mm[1]));
        if (!o) return fail(404, 'not_found', 'No such order.');
        if (kit.orderTokens.get(o.id) !== req.headers['x-order-token']) return fail(401, 'order_auth', 'Wrong order token.');
        return send(200, { order: o });
      }
      if (path === '/api/kit/host/login') return body.code === HOST_CODE ? send(200, { ok: true }) : fail(401, 'host_auth', 'Wrong host code.');
      if (path.startsWith('/api/kit/host/')) {
        if (!isHost()) return fail(401, 'host_auth', 'Sign in with the host code.');
        if (path === '/api/kit/host/overview') {
          const upcoming = kit.sessions.map((s) => ({ session: pub(s), bookings: kit.bookings.filter((b) => b.sessionId === s.id) }));
          const waiting = kit.bookings.filter((b) => b.status === 'waiting').map((b) => ({ booking: b, session: pub(sessionOf(b)) }));
          return send(200, { waiting, upcoming, events: kit.events, orders: kit.orders.slice(0, 20), mode: 'demo' });
        }
        if ((mm = m(/^\/api\/kit\/host\/bookings\/([^/]+)\/admit$/))) {
          const b = kit.bookings.find((x) => x.id === decodeURIComponent(mm[1]));
          if (!b) return fail(404, 'not_found', 'No such booking.');
          b.status = 'admitted';
          return send(200, { booking: b });
        }
        if ((mm = m(/^\/api\/kit\/host\/sessions\/([^/]+)\/(join|observe)$/))) {
          const s = kit.sessions.find((x) => x.id === decodeURIComponent(mm[1]));
          if (!s) return fail(404, 'not_found', 'No such session.');
          if (mm[2] === 'observe' && !u.observer) return fail(404, 'not_found', 'This kit has no silent observer.');
          return send(200, { join: mm[2] === 'observe' ? joinAnswer('observer', body.name || 'Quality reviewer', s) : joinAnswer('host', body.name || u.hostLabel, s) });
        }
        if (path === '/api/kit/host/sessions' && req.method === 'POST') {
          const s = session({ title: body.title, startsAt: body.startsAt, durationMin: body.durationMin, capacity: body.capacity, kind: u.flow });
          kit.sessions.push(s);
          return send(201, { session: pub(s) });
        }
        if (path === '/api/kit/host/contacts') return send(200, { contacts: [{ id: 'c_1', name: 'Sam Lee', email: 'sam@example.com' }] });
        if (path === '/api/kit/host/recordings') return send(200, { recordings: [] });
        if (path === '/api/kit/host/webhook-test') {
          const event = { id: id('e'), type: 'test', meetingId: '', receivedAt: now(), verified: true, data: {} };
          kit.events.unshift(event);
          return send(200, { event });
        }
      }
      return fail(404, 'not_found', 'No such kit API route.');
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((r) => server.close(r)),
  })));
}
