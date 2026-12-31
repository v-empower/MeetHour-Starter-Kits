// The Vue pages with a fake kit API: booking, the waiting room and its payment step, joining (the guest with the booking
// token, the host and the silent observer with the host code: the server decides each role), the shop and its orders,
// the host dashboard (sign in, admit, tabs, Orders, Observe silently, webhooks, Meeting settings) and the frame.
import { flushPromises, mount } from '@vue/test-utils';
import { h } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import KitLayout from '../../resources/js/layouts/KitLayout.vue';
import ShopPanel from '../../resources/js/components/ShopPanel.vue';
import Book from '../../resources/js/pages/Book.vue';
import Host from '../../resources/js/pages/Host.vue';
import HostMeeting from '../../resources/js/pages/HostMeeting.vue';
import NotFound from '../../resources/js/pages/NotFound.vue';
import Visit from '../../resources/js/pages/Visit.vue';
import Waiting from '../../resources/js/pages/Waiting.vue';
import { visits } from './inertia.js';
import { catalog, fakeApi, fakeMeetHour, joinAnswer, shop, useKit } from './support.js';

vi.mock('@inertiajs/vue3', () => import('./inertia.js'));

const at = (path) => window.history.replaceState(null, '', path);
const session = { id: 's_1', title: 'Video visit', kind: 'slot', startsAt: '2026-12-30T10:00:00Z', durationMin: 30, capacity: 1, seatsLeft: 0, status: 'scheduled', hasMeeting: false };
const booking = (extra = {}) => ({ id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', notes: '', status: 'booked', paymentStatus: 'none', ...extra });
let wrapper = null;
const show = (component, props) => { wrapper = mount(component, { props }); return wrapper; };

beforeEach(() => { visits.length = 0; at('/'); });
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear(); delete window.MeetHourExternalAPI; });

describe('the frame', () => {
  it('names Meet Hour, except for white-label kits', () => {
    useKit('clinic', 'telehealth');
    let w = mount({ render: () => h(KitLayout, null, { default: () => h(NotFound) }) });
    expect(w.text()).toContain('Video meetings by Meet Hour');
    expect(w.find('a[href="https://meethour.io"]').exists()).toBe(true);
    expect(w.text()).toContain('This page could not be found');
    w.unmount();
    useKit('clinic', 'white-label');
    w = mount({ render: () => h(KitLayout, null, { default: () => h(NotFound) }) });
    expect(w.text()).not.toContain('Meet Hour');
    expect(w.text()).toContain('Photo: Unsplash');
    w.unmount();
  });

  it('switches light and dark and keeps the choice', async () => {
    useKit();
    const w = mount({ render: () => h(KitLayout, null, { default: () => 'x' }) });
    await w.find('[data-theme-toggle]').trigger('click');
    const scheme = document.documentElement.dataset.scheme;
    expect(['light', 'dark']).toContain(scheme);
    expect(localStorage.getItem('kit-scheme')).toBe(scheme);
    w.unmount();
  });
});

describe('booking', () => {
  it('one-to-one: picks a free time and goes to the waiting room with the private link', async () => {
    const { u } = useKit('clinic', 'telehealth');
    const calls = fakeApi({
      'GET /api/kit/slots*': { date: 'x', timezone: 'UTC', slots: [{ startsAt: '2027-01-04T09:00:00.000Z', available: false }, { startsAt: '2027-01-04T09:30:00.000Z', available: true }] },
      'POST /api/kit/bookings': [201, { booking: booking({ id: 'b_9' }), session, guestToken: 'tok en' }],
    });
    const w = show(Book, { flow: 'one_to_one', copy: u.copy.book, heading: 'Book a video visit' });
    await flushPromises();
    expect(w.findAll('[data-days] .day')).toHaveLength(7);
    await w.find('form').trigger('submit');
    expect(w.find('.alert.error').text()).toBe('Please pick a time.');
    expect(w.find('.slot[data-at="2027-01-04T09:00:00.000Z"]').attributes('disabled')).toBeDefined();
    await w.find('.slot[data-at="2027-01-04T09:30:00.000Z"]').trigger('click');
    await w.find('#name').setValue('Jordan Reyes');
    await w.find('#email').setValue('jordan@example.com');
    await w.find('form').trigger('submit');
    await flushPromises();
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/kit/bookings', body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2027-01-04T09:30:00.000Z' } });
    expect(visits.at(-1).url).toBe('/visit/b_9/waiting?t=tok%20en');
    expect(localStorage.getItem('kit-booking-b_9')).toBe('tok en');
  });

  it('classes: the first session with seats is picked; full ones cannot be', async () => {
    const { u } = useKit('education', 'classroom');
    const calls = fakeApi({
      'GET /api/kit/sessions': { sessions: [{ ...session, id: 's_full', seatsLeft: 0 }, { ...session, id: 's_open', title: 'Algebra', seatsLeft: 3 }] },
      'POST /api/kit/bookings': [201, { booking: booking(), session, guestToken: 't' }],
    });
    const w = show(Book, { flow: 'group', copy: u.copy.book, heading: 'x' });
    await flushPromises();
    expect(w.find('[data-session="s_full"]').attributes('disabled')).toBeDefined();
    expect(w.find('[data-session="s_open"]').attributes('aria-pressed')).toBe('true');
    expect(w.find('[data-session="s_open"] .badge').text()).toContain('3');
    await w.find('#name').setValue('Sam');
    await w.find('#email').setValue('sam@example.com');
    await w.find('form').trigger('submit');
    await flushPromises();
    expect(calls.at(-1).body).toMatchObject({ sessionId: 's_open' });
  });

  it('queue: joins without a time or session; errors from the API show', async () => {
    const { u } = useKit('tech', 'support');
    const calls = fakeApi({ 'POST /api/kit/bookings': [422, { error: 'invalid', message: 'Please enter your name (1-60 characters).' }] });
    const w = show(Book, { flow: 'queue', copy: u.copy.book, heading: 'x' });
    await w.find('form').trigger('submit');
    await flushPromises();
    expect(calls.at(-1).body).toEqual({ name: '', email: '', notes: '' });
    expect(w.find('.alert.error').text()).toBe('Please enter your name (1-60 characters).');
  });
});

describe('payments', () => {
  it('the waiting room shows the payment step, then marks the booking paid (test payments)', async () => {
    const { u } = useKit('coaching', 'paid-sessions');
    at('/visit/b_1/waiting?t=guest-token');
    const unpaid = booking({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    const calls = fakeApi({
      'GET /api/kit/bookings/b_1': { booking: unpaid, session },
      'POST /api/kit/bookings/b_1/pay': (body) => ({ booking: { ...unpaid, paymentStatus: 'paid' }, returnUrl: body.returnUrl }),
    });
    const w = show(Waiting, { id: 'b_1', admit: false, flow: u.flow, copy: { ...u.copy.waiting, done: u.copy.book.done, doneText: u.copy.book.doneText },
      demoNote: u.copy.demo.booked, pay: u.copy.pay, payments: { provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' }, icons: { pay: '<svg></svg>' } });
    await flushPromises();
    expect(w.find('[data-pay-step]').exists()).toBe(true);
    expect(w.text()).toContain('Test payment: no money is taken.');
    expect(w.find('[data-pay]').text()).toBe('Pay $25.00');
    expect(w.text()).toContain(u.copy.demo.booked);
    await w.find('[data-pay]').trigger('click');
    await flushPromises();
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/kit/bookings/b_1/pay', headers: { 'X-Booking-Token': 'guest-token' }, body: { returnUrl: 'http://localhost:8000/visit/b_1/waiting?checkout=1' } });
    expect(w.find('[data-pay-step]').exists()).toBe(false);
    expect(w.find('.kv .badge.live').text()).toBe('Paid · $25.00');
  });

  it('the meeting page answers 402 with the payment step, then joins', async () => {
    const { u } = useKit('coaching', 'paid-sessions');
    const started = fakeMeetHour();
    at('/visit/b_1?t=guest-token');
    let paid = false;
    fakeApi({
      'POST /api/kit/bookings/b_1/join': () => (paid ? { join: joinAnswer() } : [402, { error: 'payment_required', message: 'Please pay to join.' }]),
      'GET /api/kit/bookings/b_1': { booking: booking({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' }), session },
      'POST /api/kit/bookings/b_1/pay': () => { paid = true; return { booking: booking({ paymentStatus: 'paid' }) }; },
    });
    const w = show(Visit, { id: 'b_1', copy: u.copy.visit, pay: u.copy.pay, payments: { provider: 'test', label: 'Seat' }, icons: { pay: '' }, shop: null });
    await flushPromises();
    expect(w.find('.pay-card [data-pay-step]').exists()).toBe(true);
    await w.find('[data-pay]').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="meeting"]').exists()).toBe(true);
    expect(started).toHaveLength(1);
  });

  it('the shop sends orders with the buyer and shows them paid (test payments)', async () => {
    const { u } = useKit('restaurant', 'live-shopping');
    const calls = fakeApi({
      'POST /api/kit/orders': (body) => [201, { order: { id: 'o_1', productId: body.productId, productName: 'Linen apron', quantity: body.quantity, amount: 3200 * body.quantity, currency: 'USD', status: 'paid' }, orderToken: 'ot' }],
    });
    const w = show(ShopPanel, { shop: shop(u) });
    await flushPromises();
    expect(w.find('.pay-note').text()).toBe('Test payment: no money is taken.');
    expect(w.findAll('[data-product]')).toHaveLength(u.products.length);
    expect(w.find('[data-product="p_1"] .price').text()).toBe('$32.00');
    await w.find('[data-buy="p_1"]').trigger('click');
    expect(w.find('.alert.error').text()).toBe('Please enter your name.');
    await w.find('#shop-name').setValue('Jordan');
    await w.find('#shop-email').setValue('jordan@example.com');
    await w.find('#qty-p_1').setValue('2');
    await w.find('[data-buy="p_1"]').trigger('click');
    await flushPromises();
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/kit/orders', body: { productId: 'p_1', quantity: 2, name: 'Jordan', email: 'jordan@example.com' } });
    expect(w.find('.order-row').text()).toContain('Linen apron × 2');
    expect(w.find('.order-row .badge.live').text()).toBe('Paid');
    expect(JSON.parse(localStorage.getItem('kit-orders'))).toEqual([{ id: 'o_1', token: 'ot' }]);
  });
});

describe('joining: tokens by role (the server decides; the pages only send the booking token or the host code)', () => {
  it('a guest joins with the booking token and the embed gets the toolbar', async () => {
    const { u } = useKit('clinic', 'telehealth');
    const started = fakeMeetHour();
    at('/visit/b_1?t=guest-token');
    const calls = fakeApi({ 'POST /api/kit/bookings/b_1/join': { join: joinAnswer() } });
    const w = show(Visit, { id: 'b_1', copy: u.copy.visit, pay: null, payments: null, icons: {}, shop: null });
    await flushPromises();
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/kit/bookings/b_1/join', headers: { 'X-Booking-Token': 'guest-token' }, body: null });
    expect(started[0].domain).toBe('meethour.io');
    expect(started[0].options.configOverwrite.toolbarButtons).toEqual(['microphone', 'camera', 'hangup']);
    expect(started[0].options.configOverwrite.prejoinPageEnabled).toBe(true);
    expect(w.find('.meeting iframe').exists()).toBe(true);
    expect(w.find('.meeting-bar .badge').text()).toContain('Demo meeting');
  });

  it('a guest the host has not admitted goes back to the waiting room', async () => {
    const { u } = useKit('clinic', 'telehealth');
    at('/visit/b_1?t=guest-token');
    fakeApi({ 'POST /api/kit/bookings/b_1/join': [409, { error: 'not_admitted', message: 'Wait for the host.' }] });
    show(Visit, { id: 'b_1', copy: u.copy.visit, pay: null, payments: null, icons: {}, shop: null });
    await flushPromises();
    expect(visits.at(-1)).toMatchObject({ url: '/visit/b_1/waiting?t=guest-token', replace: true });
  });

  it('demo meetings that cannot start say why', async () => {
    const { u } = useKit('clinic', 'telehealth');
    fakeApi({ 'POST /api/kit/bookings/b_1/join': [503, { error: 'demo_unavailable', message: 'The demo service did not answer.' }] });
    const w = show(Visit, { id: 'b_1', copy: u.copy.visit, pay: null, payments: null, icons: {}, shop: null });
    await flushPromises();
    expect(w.find('[role="alert"] h1').text()).toBe('Demo meetings are not available right now');
  });

  it('the host joins with the host code (cookie); the server answers role host', async () => {
    useKit('clinic', 'telehealth');
    const started = fakeMeetHour();
    const calls = fakeApi({ 'POST /api/kit/host/sessions/s_1/join': { join: joinAnswer({ role: 'host' }) } });
    const w = show(HostMeeting, { id: 's_1', role: 'host', hostLabel: 'Clinician', observer: null, icons: {} });
    await flushPromises();
    expect(calls[0]).toMatchObject({ path: '/api/kit/host/sessions/s_1/join', body: { name: 'Clinician' } });
    expect(w.find('h1').text()).toBe('Clinician view');
    expect(started).toHaveLength(1);
  });

  it('without the host code the host page goes to the sign-in', async () => {
    useKit();
    fakeApi({ 'POST /api/kit/host/sessions/s_1/join': [401, { error: 'host_auth', message: 'Sign in.' }] });
    show(HostMeeting, { id: 's_1', role: 'host', hostLabel: 'Clinician', observer: null, icons: {} });
    await flushPromises();
    expect(visits.at(-1)).toMatchObject({ url: '/host', replace: true });
  });

  it('the silent observer gets the ghost toolbar; demo mode says the observer is visible', async () => {
    const { u } = useKit('clinic', 'quality-review');
    const started = fakeMeetHour();
    const ghost = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];
    const calls = fakeApi({ 'POST /api/kit/host/sessions/s_1/observe': { join: joinAnswer({ role: 'observer', observerVisible: true, conference: { toolbar: ghost, config: {}, featureFlags: {} } }) } });
    const w = show(HostMeeting, { id: 's_1', role: 'observer', hostLabel: u.hostLabel, observer: u.copy.observer, icons: { observer: '<svg class="feather-eye-off"></svg>' } });
    await flushPromises();
    expect(calls[0].path).toBe('/api/kit/host/sessions/s_1/observe');
    expect(w.find('.observer-head h1').text()).toBe(u.copy.observer.title);
    expect(w.find('.alert[role="status"]').text()).toBe(u.copy.observer.visible);
    expect(started[0].options.configOverwrite.toolbarButtons).toEqual(ghost);
    expect(started[0].options.configOverwrite.toolbarButtons).not.toContain('microphone');
  });
});

describe('the host dashboard', () => {
  const hostProps = (u, extra = {}) => ({
    heading: `${u.hostLabel} dashboard`, tab: null, flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, hint: 'demo', hostLabel: u.hostLabel, guestLabel: u.guestLabel,
    session: u.session, live: false, colors: { primary: '#0f766e', dark: '#134e4a', accent: '#f59e0b' }, plan: u.plan || 'developer',
    planBadge: u.plan === 'webinar' ? u.copy.plan.webinar : null, paidBookings: u.payment?.mode === 'booking', pay: u.copy.pay || null,
    payProvider: u.payment ? 'test' : null, shop: u.payment?.mode === 'products' ? u.copy.shop : null, observer: u.observer ? u.copy.observer : null,
    scheduledLabel: u.copy.demo.scheduled, ...extra,
  });
  const overview = (extra = {}) => ({ waiting: [{ booking: booking({ status: 'waiting' }), session }], upcoming: [{ session, bookings: [booking()] }], events: [], orders: [], mode: 'demo', ...extra });

  it('signs in with the host code, then admits who is waiting', async () => {
    const { u } = useKit('clinic', 'telehealth');
    let signedIn = false;
    const calls = fakeApi({
      'GET /api/kit/host/overview': () => (signedIn ? overview() : [401, { error: 'host_auth', message: 'Sign in with the host code.' }]),
      'POST /api/kit/host/login': (body) => { signedIn = body.code === 'demo'; return signedIn ? { ok: true } : [401, { error: 'host_auth', message: 'Wrong code.' }]; },
      'POST /api/kit/host/bookings/b_1/admit': { booking: booking({ status: 'admitted' }) },
    });
    const w = show(Host, hostProps(u));
    await flushPromises();
    expect(w.find('#code').element.value).toBe('demo');
    expect(w.text()).toContain('In demo mode it is demo.');
    await w.find('form').trigger('submit');
    await flushPromises();
    expect(calls.find((c) => c.path === '/api/kit/host/login').body).toEqual({ code: 'demo' });
    expect(w.find('h1').text()).toBe('Clinician dashboard');
    expect(w.find('#waiting-title .badge').text()).toBe('1');
    await w.findAll('#waiting-title ~ .list .btn.small')[0].trigger('click');
    await flushPromises();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/kit/host/bookings/b_1/admit')).toBe(true);
    expect(w.findAll('[data-tab]').map((b) => b.attributes('data-tab'))).toEqual(['today', 'settings', 'webhooks', 'contacts', 'recordings']);
  });

  it('use cases that sell get the Orders tab with paid and unpaid orders', async () => {
    const { u } = useKit('restaurant', 'live-shopping');
    fakeApi({ 'GET /api/kit/host/overview': overview({ orders: [
      { id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Jordan', buyerEmail: 'j@example.com', status: 'paid', createdAt: '2026-12-30T10:00:00Z' },
      { id: 'o_2', productId: 'p_2', productName: 'Ceramic mug', quantity: 1, amount: 1800, currency: 'USD', buyerName: 'Sam', buyerEmail: 's@example.com', status: 'unpaid', createdAt: '2026-12-30T10:05:00Z' },
    ] }) });
    const w = show(Host, hostProps(u, { tab: 'orders' }));
    await flushPromises();
    expect(w.find('[data-tab="orders"]').attributes('aria-selected')).toBe('true');
    expect(w.text()).toContain('test payments, nothing is charged');
    const rows = w.findAll('[data-panel] .row');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain('$64.00');
    expect(rows[0].find('.badge.live').text()).toBe(u.copy.pay.paid);
    expect(rows[1].find('.badge.wait').text()).toBe(u.copy.pay.unpaid);
    expect(w.find('.badge.plan').text()).toBe(u.copy.plan.webinar);
  });

  it('paid bookings show paid / unpaid badges; quality review offers Observe silently', async () => {
    let { u } = useKit('coaching', 'paid-sessions');
    fakeApi({ 'GET /api/kit/host/overview': overview({ waiting: [], upcoming: [{ session, bookings: [booking({ paymentStatus: 'paid' }), booking({ id: 'b_2', paymentStatus: 'unpaid' })] }] }) });
    let w = show(Host, hostProps(u));
    await flushPromises();
    expect(w.find('.badge.live').text()).toBe(`${u.copy.pay.paid} 1`);
    expect(w.find('.badge.wait').text()).toBe(`${u.copy.pay.unpaid} 1`);
    expect(w.find('[data-observe]').exists()).toBe(false);
    w.unmount();
    ({ u } = useKit('clinic', 'quality-review'));
    fakeApi({ 'GET /api/kit/host/overview': overview() });
    w = show(Host, hostProps(u));
    await flushPromises();
    await w.find('[data-observe]').trigger('click');
    expect(visits.at(-1).url).toBe('/host/session/s_1/observe');
  });

  it('live mode marks sessions scheduled on Meet Hour', async () => {
    const { u } = useKit('clinic', 'telehealth');
    fakeApi({ 'GET /api/kit/host/overview': overview({ mode: 'live', upcoming: [{ session: { ...session, hasMeeting: true }, bookings: [] }] }) });
    const w = show(Host, hostProps(u, { live: true, hint: null }));
    await flushPromises();
    expect(w.text()).toContain('Live: meetings on your Meet Hour account.');
    expect(w.text()).toContain('Scheduled on Meet Hour');
  });

  it('webhooks: a signed test event, and the tab stays in the address', async () => {
    const { u } = useKit('clinic', 'telehealth');
    const calls = fakeApi({ 'GET /api/kit/host/overview': overview(), 'POST /api/kit/host/webhook-test': { event: { id: 'e_1', type: 'test', meetingId: 'TEST', receivedAt: '2026-12-30T10:00:00Z', verified: true, data: {} } } });
    const w = show(Host, hostProps(u));
    await flushPromises();
    await w.find('[data-tab="webhooks"]').trigger('click');
    expect(visits.at(-1)).toMatchObject({ url: '/?tab=webhooks', replace: true });
    await w.find('[data-panel] .btn.small').trigger('click');
    await flushPromises();
    expect(calls.some((c) => c.path === '/api/kit/host/webhook-test')).toBe(true);
    expect(w.find('[data-alerts] .alert').text()).toBe('Test webhook received and its signature checked.');
  });

  it('meeting settings: toolbar buttons and Config Settings are saved', async () => {
    const { u } = useKit('clinic', 'telehealth');
    const conf = catalog.conference;
    const settings = { toolbar: ['microphone', 'camera', 'hangup'], ui: {}, config: { prejoinPageEnabled: true }, meetingOptions: ['ALLOW_GUEST'], themeColors: true, configSource: 'kit' };
    const calls = fakeApi({
      'GET /api/kit/host/overview': overview(),
      'GET /api/kit/host/conference': { settings, toolbar: conf.toolbar, configOptions: conf.configOptions, mode: 'demo' },
      'POST /api/kit/host/conference': (body) => ({ settings: { ...settings, ...body } }),
    });
    const w = show(Host, hostProps(u, { tab: 'settings' }));
    await flushPromises();
    expect(w.findAll('.mm-bar span')).toHaveLength(3);
    const chat = w.findAll('.chip').find((c) => c.text() === (conf.toolbar.find((t) => t.value === 'chat')?.label));
    await chat.find('input').setValue(true);
    expect(w.findAll('.mm-bar span')).toHaveLength(4);
    expect(w.find('input[name="src"][disabled]').exists()).toBe(true); // "My account's Config Settings" needs your own keys
    await w.find('[data-action="save"]').trigger('click');
    await flushPromises();
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/kit/host/conference', body: { toolbar: ['microphone', 'camera', 'hangup', 'chat'], themeColors: true, configSource: 'kit' } });
    expect(w.find('[data-messages] .alert').text()).toContain('Saved.');
  });
});
