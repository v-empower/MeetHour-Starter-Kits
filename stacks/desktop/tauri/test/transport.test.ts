// The app's requests go through the Rust core (src/native.ts coreFetch → the kit_request command); outside the app the
// same calls fall back to the browser. The guest and host calls keep their secrets on this computer (src/state.ts).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createClient, isUnreachable } from '../src/lib/api';
import { coreFetch, desktop, inApp } from '../src/native';
import { api, kitClient, state, useDesktop } from '../src/state';
import * as storage from '../src/lib/storage';

afterEach(() => clearMocks());

describe('requests through the Rust core', () => {
  it('sends method, URL, headers and body to kit_request and reads the answer', async () => {
    const asked: { cmd: string; args: Record<string, unknown> }[] = [];
    mockIPC((cmd, args) => {
      asked.push({ cmd, args: args as Record<string, unknown> });
      return { status: 402, body: JSON.stringify({ error: 'payment_required', message: 'Please pay to join.' }) };
    });
    expect(inApp()).toBe(true);
    const client = createClient({ baseUrl: 'http://localhost:4030', fetch: coreFetch as unknown as typeof fetch });
    const e = await client.join('b_1', 'tok').catch((x) => x);
    expect(e.code).toBe('payment_required');
    expect(asked[0].cmd).toBe('kit_request');
    expect(asked[0].args).toMatchObject({ method: 'POST', url: 'http://localhost:4030/api/kit/bookings/b_1/join', body: '{}' });
    expect((asked[0].args.headers as Record<string, string>)['X-Booking-Token']).toBe('tok');
  });

  it('turns a core error into an unreachable server', async () => {
    mockIPC(() => { throw new Error('network: connection refused'); });
    const client = createClient({ baseUrl: 'http://localhost:4030', fetch: coreFetch as unknown as typeof fetch });
    const e = await client.config().catch((x) => x);
    expect(isUnreachable(e)).toBe(true);
    expect(e.url).toBe('http://localhost:4030/api/kit/config');
  });

  it('answers 204 without a body', async () => {
    mockIPC(() => ({ status: 204, body: '' }));
    const r = await coreFetch('http://localhost:4030/api/kit/health');
    expect(r.status).toBe(204);
  });

  it('asks the core for settings, server changes, images, links and the meeting media', async () => {
    const asked: string[] = [];
    mockIPC((cmd, args) => {
      asked.push(`${cmd} ${JSON.stringify(args ?? {})}`);
      if (cmd === 'kit_settings' || cmd === 'kit_set_server') return { apiBase: 'http://localhost:4030', serverAddress: '', defaultApiBase: 'http://localhost:4030', conferenceDomains: ['meethour.io'], appName: 'Clinic' };
      if (cmd === 'kit_image') return 'data:image/jpeg;base64,AAAA';
      return null;
    });
    expect((await desktop.settings()).apiBase).toBe('http://localhost:4030');
    await desktop.setServer('localhost:4031');
    expect(await desktop.image('http://localhost:4030/themes/clinic.jpg')).toBe('data:image/jpeg;base64,AAAA');
    await desktop.openExternal('https://checkout.stripe.com/c/pay/cs_test_1');
    await desktop.meetingMedia('meethour.io');
    await desktop.meetingMedia(null);
    expect(asked).toEqual([
      'kit_settings {}',
      'kit_set_server {"address":"localhost:4031"}',
      'kit_image {"url":"http://localhost:4030/themes/clinic.jpg"}',
      'open_external {"url":"https://checkout.stripe.com/c/pay/cs_test_1"}',
      'meeting_media {"host":"meethour.io"}',
      'meeting_media {"host":null}',
    ]);
  });
});

describe('guest and host calls keep their secrets on this computer', () => {
  const sent: { url: string; headers: Record<string, string> }[] = [];
  beforeEach(() => {
    localStorage.clear();
    sent.length = 0;
    state.settings = { ...state.settings, apiBase: 'http://localhost:4030' };
    useDesktop({
      ...desktop,
      fetch: async (url: string, init?: RequestInit) => {
        sent.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
        if (url.endsWith('/api/kit/bookings')) return new Response(JSON.stringify({ booking: { id: 'b_1', name: 'Jordan', email: 'j@example.com', status: 'booked' }, session: { id: 's_1', title: 'Visit', startsAt: '2027-01-04T10:00:00Z', durationMin: 30 }, guestToken: 'secret-token' }), { status: 201 });
        if (url.endsWith('/api/kit/orders')) return new Response(JSON.stringify({ order: { id: 'o_1', productName: 'Apron', quantity: 1, amount: 3200, currency: 'USD', status: 'unpaid', createdAt: '2027-01-01T10:00:00Z', buyerName: 'J', buyerEmail: 'j@example.com' }, orderToken: 'order-token', checkoutUrl: 'https://checkout.stripe.com/x' }), { status: 201 });
        if (url.endsWith('/api/kit/orders/o_1')) return new Response(JSON.stringify({ order: { id: 'o_1', status: 'paid' } }), { status: 200 });
        if (url.endsWith('/api/kit/bookings/gone')) return new Response(JSON.stringify({ error: 'not_found', message: 'No booking' }), { status: 404 });
        return new Response('{}', { status: 200 });
      },
    });
  });

  it('keeps the guest token from a booking and sends it with that booking only', async () => {
    await api.book({ name: 'Jordan', email: 'j@example.com', startsAt: '2027-01-04T10:00:00Z' });
    expect(storage.getBookingToken('b_1')).toBe('secret-token');
    expect(api.savedBookings()[0]).toMatchObject({ id: 'b_1', title: 'Visit', name: 'Jordan' });
    await api.checkin('b_1');
    expect(sent[1].headers['X-Booking-Token']).toBe('secret-token');
    await expect(api.join('other')).rejects.toMatchObject({ code: 'not_on_device' });
  });

  it('forgets a booking the kit server no longer has', async () => {
    storage.saveBooking({ id: 'gone', title: 'Old', startsAt: '2027-01-01T10:00:00Z', durationMin: 30 }, 'old-token');
    await expect(api.booking('gone')).rejects.toMatchObject({ status: 404 });
    expect(storage.getBookingToken('gone')).toBeNull();
  });

  it('keeps order tokens and asks again about unpaid orders', async () => {
    const r = await api.order({ productId: 'p_1', name: 'J', email: 'j@example.com' });
    expect(r.checkoutUrl).toBe('https://checkout.stripe.com/x');
    expect(storage.getOrderToken('o_1')).toBe('order-token');
    const orders = await api.orders();
    expect(orders[0].status).toBe('paid');
    expect(sent.at(-1)?.headers['X-Order-Token']).toBe('order-token');
  });

  it('signs the host in, sends the code with host calls, and signs out', async () => {
    expect(api.host.signedIn()).toBe(false);
    await api.host.login(' demo ');
    expect(api.host.signedIn()).toBe(true);
    await api.host.overview();
    expect(sent.at(-1)?.headers['X-Host-Code']).toBe('demo');
    api.host.logout();
    expect(api.host.signedIn()).toBe(false);
    expect(kitClient().baseUrl).toBe('http://localhost:4030');
  });
});
