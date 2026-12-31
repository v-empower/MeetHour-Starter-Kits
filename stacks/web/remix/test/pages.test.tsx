// The pages as the server renders them (route modules' loaders, actions and components, through React Router's static
// handler): the frame, booking per flow, the waiting room and meeting page frames, the host dashboard signed out and in
// (tabs, orders, Observe silently, plan badge, "Scheduled on Meet Hour"), the host's session pages and "not found".
import { describe, expect, it } from 'vitest';
import { call, fakeMeetHour, hostCookie, html, live, nextWeekday, render, useKit } from './helpers';
import { theme, useCase } from '../app/.server/kit';
import { load } from '../app/.server/store';

useKit();

describe('frame and home', () => {
  it('home: theme texts and photo, the use case call to action, demo ribbon, Meet Hour credit', async () => {
    const r = await render('/');
    expect(r.status).toBe(200);
    expect(r.html).toContain(html(theme().texts.text1));
    expect(r.html).toContain('/themes/clinic.jpg');
    expect(r.html).toContain('Demo mode: sample data and a 10-minute test meeting');
    expect(r.html).toContain(`${html(useCase().copy.cta)} →`);
    expect(r.html).toContain('Video meetings by');
    expect(r.html).not.toContain('data-shop');
  });

  it('white-label kits drop the Meet Hour line; selling use cases show the shop with the test-payment notice', async () => {
    process.env.KIT_USE_CASE = 'white-label';
    expect((await render('/')).html).not.toContain('Video meetings by');
    process.env.KIT_USE_CASE = 'live-shopping';
    const shop = (await render('/')).html;
    expect(shop).toContain('data-shop');
    expect(shop).toContain('Linen apron');
    expect(shop).toContain('$32.00');
    expect(shop).toContain('Test payment: no money is taken.');
    expect(shop).toContain('aria-label="Quantity: Linen apron"');
  });

  it('unknown pages: the themed 404', async () => {
    const r = await render('/no-such-page');
    expect(r.status).toBe(404);
    expect(r.html).toContain('This page could not be found');
    expect(r.html).toContain('brand-name');
  });
});

describe('booking', () => {
  it('one-to-one: weekdays and the chosen day\'s free times; the action books and opens the waiting room', async () => {
    const day = nextWeekday();
    const page = await render(`/book?date=${day}`);
    expect(page.html).toContain(`data-day="${day}"`);
    expect(page.html).toMatch(/class="slot"/);
    const slot = (await call('GET', `/api/kit/slots?date=${day}`)).json.slots.find((s: { available: boolean }) => s.available).startsAt;
    const done = await render('/book', { form: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot } });
    expect(done.status).toBe(302);
    expect(done.location).toMatch(/^\/visit\/b_[\w-]+\/waiting\?t=[\w-]{40,}$/);
    const again = await render('/book', { form: { name: 'Sam', email: 'sam@example.com', startsAt: slot } });
    expect(again.status).toBe(409);
    expect(again.html).toContain('Someone just booked this time');
  });

  it('classes: the timetable with seats; queue: details only', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const classes = (await render('/book')).html;
    expect(classes).toContain('session-pick');
    expect(classes).toMatch(/seats left/);
    process.env.KIT_USE_CASE = 'support';
    const queue = await render('/book');
    expect(queue.html).not.toContain('session-pick');
    expect(queue.html).toContain('max-width:560px');
    const joined = await render('/book', { form: { name: 'Sam' } });
    expect(joined.status).toBe(302);
  });

  it('waiting room and meeting page render their frame (the browser loads the booking with its token)', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    expect((await render('/visit/b_x/waiting?t=abc')).html).toContain('id="waiting"');
    process.env.KIT_USE_CASE = 'live-shopping';
    const visit = (await render('/visit/b_x?t=abc')).html;
    expect(visit).toContain('id="visit"');
    expect(visit).toContain('shop-panel card');
  });
});

describe('host dashboard', () => {
  it('signed out: the sign-in form with the demo hint; the action signs in with a cookie', async () => {
    const out = await render('/host');
    expect(out.html).toContain('name="intent" value="login"');
    expect(out.html).toContain('In demo mode it is <code>demo</code>');
    const wrong = await render('/host', { form: { intent: 'login', code: 'nope' } });
    expect(wrong.status).toBe(401);
    expect(wrong.html).toContain('That host code is not right.');
    const ok = await render('/host?tab=settings', { form: { intent: 'login', code: 'demo' } });
    expect(ok.status).toBe(302);
    expect(ok.location).toBe('/host?tab=settings');
    expect(ok.headers?.get('set-cookie')).toMatch(/^kit_host=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax/);
  });

  it('signed in: waiting and upcoming, tabs, and the actions admit and add sessions', async () => {
    const page = await render('/host', { cookie: hostCookie() });
    expect(page.html).toContain('Clinician dashboard');
    expect(page.html).toContain('Patients waiting');
    for (const tab of ['Meeting settings', 'Webhooks', 'Contacts', 'Recordings']) expect(page.html).toContain(`>${tab}</button>`);
    expect(page.html).not.toContain('data-tab="orders"');
    const waiting = load().bookings.find((b) => b.status === 'waiting')!;
    expect((await render('/host', { form: { intent: 'admit', bookingId: waiting.id } })).status).toBe(401);
    expect((await render('/host', { cookie: hostCookie(), form: { intent: 'admit', bookingId: waiting.id } })).status).toBe(200);
    expect(load().bookings.find((b) => b.id === waiting.id)!.status).toBe('admitted');
    process.env.KIT_USE_CASE = 'classroom';
    const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await render('/host', { cookie: hostCookie(), form: { intent: 'add-session', title: 'Algebra', startsAt, durationMin: '45', capacity: '20' } });
    expect(load().sessions.some((s) => s.title === 'Algebra' && s.capacity === 20)).toBe(true);
  });

  it('use case features: orders tab, Observe silently, plan badge, Scheduled on Meet Hour (live)', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const shop = (await render('/host?tab=orders', { cookie: hostCookie() })).html;
    expect(shop).toContain('data-tab="orders"');
    expect(shop).toContain('aria-selected="true" data-tab="orders"');
    expect(shop).toContain('Needs the Meet Hour Webinar plan in live mode');
    process.env.KIT_USE_CASE = 'quality-review';
    await call('POST', '/api/kit/bookings', { name: 'Ada', email: 'ada@example.com', startsAt: (await call('GET', `/api/kit/slots?date=${nextWeekday()}`)).json.slots[0].startsAt });
    const qa = (await render('/host', { cookie: hostCookie() })).html;
    expect(qa).toContain('data-observe=');
    expect(qa).toContain('Observe silently');
    const demoCookie = hostCookie();
    live();
    process.env.KIT_USE_CASE = 'booking';
    fakeMeetHour({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR9', passcode: 'pw' } } });
    const slot = (await call('GET', `/api/kit/slots?date=${nextWeekday()}`)).json.slots[0].startsAt;
    await call('POST', '/api/kit/bookings', { name: 'Ada', email: 'ada@example.com', startsAt: slot });
    // Live mode: the demo code's cookie does not sign in; the account's own host code does.
    expect((await render('/host', { cookie: demoCookie })).html).toContain('name="intent" value="login"');
    const scheduled = (await render('/host', { cookie: hostCookie() })).html;
    expect(scheduled).toContain('Live: meetings on your Meet Hour account.');
    expect(scheduled).toContain('Scheduled on Meet Hour');
  });

  it('the host\'s session pages need the sign-in; observe is only for observer use cases', async () => {
    const out = await render('/host/session/s_x');
    expect([out.status, out.location]).toEqual([302, '/host']);
    expect((await render('/host/session/s_x', { cookie: hostCookie() })).html).toContain('Starting…');
    expect((await render('/host/session/s_x/observe', { cookie: hostCookie() })).status).toBe(404);
    process.env.KIT_USE_CASE = 'quality-review';
    expect((await render('/host/session/s_x/observe', { cookie: hostCookie() })).status).toBe(200);
  });
});
