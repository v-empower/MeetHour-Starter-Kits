// Tokens by role, over HTTP, for every use case (contract › Tokens by role): a guest (booking token) joins as a
// participant, the host (host code) as a moderator in the same meeting, the silent observer of quality review with the
// ghost toolbar (demo: a visible guest; live: the owner's hidden moderator token). Paid bookings pay first; use cases
// that sell take orders. Nobody gets a host or observer token without the host code.
const { after, afterEach, before, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { catalog, useCase } = require('../api/lib/kit');
const kit = require('../api/lib/service');
const { cleanup, fakeDemoRoles, fakeLive, firstFreeSlot, isModerator, liveMode, sent, setup, startApp } = require('./helpers');

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

/** Book the use case's way: a free slot, a seat in the first session, or the queue. */
async function book() {
  const u = useCase();
  const who = { name: 'Jordan Reyes', email: 'jordan@example.com' };
  const body = u.flow === 'one_to_one' ? { ...who, startsAt: firstFreeSlot(kit) }
    : u.flow === 'queue' ? who
      : { ...who, sessionId: (await app.request('GET', '/api/kit/sessions')).json.sessions[0].id };
  const r = await app.request('POST', '/api/kit/bookings', { body });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json;
}

const useCases = (() => { setup(); const k = Object.keys(catalog().useCases); cleanup(); return k; })();

describe('tokens by role (demo mode)', () => {
  for (const key of useCases) {
    it(`${key}: guest participant, host moderator in the same meeting${key === 'quality-review' ? ', observer' : ''}`, async () => {
      process.env.KIT_USE_CASE = key;
      fakeDemoRoles();
      const u = useCase();
      const { booking, session, guestToken } = await book();
      const guest = { 'X-Booking-Token': guestToken };
      const HOST = { 'X-Host-Code': 'demo' };

      if (u.payment?.mode === 'booking') {
        assert.equal(booking.paymentStatus, 'unpaid');
        if (!u.admit) assert.equal((await app.request('POST', `/api/kit/bookings/${booking.id}/join`, { headers: guest })).json.error, 'payment_required');
        const paid = await app.request('POST', `/api/kit/bookings/${booking.id}/pay`, { headers: guest, body: { returnUrl: `${app.base}/visit/${booking.id}/waiting?checkout=1` } });
        assert.deepEqual([paid.status, paid.json.booking.paymentStatus, paid.json.checkoutUrl], [200, 'paid', undefined]);
      } else {
        assert.equal(booking.paymentStatus, 'none');
      }
      if (u.payment?.mode === 'products') {
        const [product] = (await app.request('GET', '/api/kit/products')).json.products;
        const order = await app.request('POST', '/api/kit/orders', { body: { productId: product.id, quantity: 3, name: 'Jordan Reyes', email: 'jordan@example.com' } });
        assert.deepEqual([order.status, order.json.order.status, order.json.order.amount], [201, 'paid', product.price * 3]);
      }
      if (u.admit) {
        await app.request('POST', `/api/kit/bookings/${booking.id}/checkin`, { headers: guest });
        assert.equal((await app.request('POST', `/api/kit/bookings/${booking.id}/join`, { headers: guest })).json.error, 'not_admitted');
        assert.equal((await app.request('POST', `/api/kit/host/bookings/${booking.id}/admit`, { headers: HOST })).json.booking.status, 'admitted');
      }

      // The guest can not ask for more: the role and the id come from the booking.
      const g = await app.request('POST', `/api/kit/bookings/${booking.id}/join`, { headers: guest, body: { role: 'host', is_host: 1, userId: 'host' } });
      assert.equal(g.status, 200, JSON.stringify(g.json));
      assert.deepEqual([g.json.join.role, isModerator(g.json.join.jwt), sent('demo/token').role], ['guest', false, 'guest']);
      assert.ok(g.json.join.joinUrl.startsWith(`https://meethour.io/${g.json.join.meetingId}?`));

      assert.equal((await app.request('POST', `/api/kit/host/sessions/${session.id}/join`, { body: {} })).status, 401);
      assert.equal((await app.request('POST', `/api/kit/host/sessions/${session.id}/join`, { headers: { 'X-Host-Code': 'wrong' } })).status, 401);
      const h = await app.request('POST', `/api/kit/host/sessions/${session.id}/join`, { headers: HOST, body: { name: u.hostLabel } });
      assert.deepEqual([h.status, h.json.join.role, isModerator(h.json.join.jwt), h.json.join.meetingId], [200, 'host', true, g.json.join.meetingId]);

      const o = await app.request('POST', `/api/kit/host/sessions/${session.id}/observe`, { headers: HOST, body: { name: 'Morgan' } });
      if (u.observer) {
        assert.deepEqual([o.status, o.json.join.role, o.json.join.observerVisible, isModerator(o.json.join.jwt), o.json.join.displayName], [200, 'observer', true, false, 'Morgan (observer)']);
        assert.deepEqual(o.json.join.conference.toolbar, kit.GHOST_TOOLBAR);
        assert.equal(o.json.join.meetingId, g.json.join.meetingId);
        assert.equal((await app.request('POST', `/api/kit/host/sessions/${session.id}/observe`)).status, 401);
      } else {
        assert.deepEqual([o.status, o.json.error], [404, 'not_found']);
      }
    });
  }
});

describe('tokens by role (live mode)', () => {
  it('asks Generate JWT for app users with the role from the kit records', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'quality-review';
    process.env.KIT_JOIN_EARLY_MINUTES = String(60 * 24 * 7); // the booking is days ahead
    fakeLive();
    const { booking, session, guestToken } = await book();
    assert.equal(sent('schedulemeeting').ghost_owner, 1);
    const HOST = { 'X-Host-Code': 'live-code' };
    await app.request('POST', `/api/kit/host/bookings/${booking.id}/admit`, { headers: HOST });
    const joined = await app.request('POST', `/api/kit/bookings/${booking.id}/join`, { headers: { 'X-Booking-Token': guestToken }, body: { role: 'moderator' } });
    assert.deepEqual([joined.status, joined.json.join.role, joined.json.join.jwt], [200, 'guest', 'live-jwt']);
    const guest = sent('getjwt');
    assert.deepEqual([guest.app_user_id, guest.is_host, guest.role, guest.app_user_email, guest.contact_id], [`guest-${booking.id}`, 0, 'participant', 'jordan@example.com', undefined]);
    assert.equal(guest.ui_config.applyMeetingSettings, 'true');

    await app.request('POST', `/api/kit/host/sessions/${session.id}/join`, { headers: HOST, body: { name: 'Dana' } });
    const host = sent('getjwt');
    assert.deepEqual([host.app_user_id, host.app_user_name, host.is_host, host.role], ['host', 'Dana', 1, 'moderator']);

    const observe = await app.request('POST', `/api/kit/host/sessions/${session.id}/observe`, { headers: HOST, body: { name: 'Morgan' } });
    const observer = sent('getjwt');
    assert.deepEqual([observer.app_user_id, observer.app_user_email, observer.is_host, observer.role], ['observer', 'u', 1, 'moderator']);
    assert.deepEqual(observer.ui_config.TOOLBAR_BUTTONS, kit.GHOST_TOOLBAR);
    assert.deepEqual([observe.json.join.role, observe.json.join.observerVisible], ['observer', false]);
    assert.equal((await app.request('POST', `/api/kit/host/sessions/${session.id}/observe`, { headers: { 'X-Host-Code': 'demo' } })).status, 401);
  });
});
