import { beforeEach, describe, expect, it } from '@jest/globals';
import { createClient, isDemoUnavailable, isHostAuth, isUnreachable, KitApiError, normaliseBase, resolveApiBase } from '../src/api';

interface Call { url: string; init: RequestInit }
let calls: Call[] = [];

/** A fetch that answers from a table (path → [status, body]) and records what it was asked. */
function fakeFetch(answers: Record<string, [number, unknown] | Error | (() => Promise<never>)>) {
  return (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const key = Object.keys(answers).find((k) => url.endsWith(k) || url.includes(`${k}?`));
    const missing: [number, unknown] = [404, { error: 'not_found', message: 'No such kit API route.' }];
    const answer = key ? answers[key] : missing;
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return answer();
    const [status, body] = answer;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
}

const headers = (c: Call) => c.init.headers as Record<string, string>;

beforeEach(() => {
  calls = [];
});

describe('API base URL', () => {
  it('uses the explicit address, else the simulator / emulator host', () => {
    expect(resolveApiBase('http://192.168.1.20:3000/', 'ios')).toBe('http://192.168.1.20:3000');
    expect(resolveApiBase('kit.example.com', 'android')).toBe('http://kit.example.com');
    expect(resolveApiBase('', 'ios')).toBe('http://localhost:3000');
    expect(resolveApiBase(undefined, 'android')).toBe('http://10.0.2.2:3000');
    expect(resolveApiBase('', 'ios', 4200)).toBe('http://localhost:4200');
    expect(resolveApiBase(null, 'android', 8080)).toBe('http://10.0.2.2:8080');
    expect(resolveApiBase('http://192.168.1.20:5000', 'android', 8080)).toBe('http://192.168.1.20:5000');
    expect(normaliseBase('https://kit.example.com///')).toBe('https://kit.example.com');
  });
});

describe('kit API client', () => {
  it('sends the booking token to guest endpoints and JSON bodies to POSTs', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({
      '/api/kit/bookings': [201, { booking: { id: 'b_1' }, session: { id: 's_1' }, guestToken: 'tok' }],
      '/api/kit/bookings/b_1': [200, { booking: { id: 'b_1', status: 'booked' }, session: { id: 's_1' } }],
      '/api/kit/bookings/b_1/checkin': [200, { booking: { id: 'b_1', status: 'waiting' } }],
    }) });
    const booked = await api.book({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00.000Z' });
    expect(booked.guestToken).toBe('tok');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00.000Z' });
    expect(headers(calls[0])['Content-Type']).toBe('application/json');
    expect(headers(calls[0])['X-Booking-Token']).toBeUndefined();

    await api.booking('b_1', 'tok');
    expect(calls[1].url).toBe('http://localhost:3000/api/kit/bookings/b_1');
    expect(calls[1].init.method).toBe('GET');
    expect(headers(calls[1])['X-Booking-Token']).toBe('tok');
    expect(headers(calls[1])['X-Host-Code']).toBeUndefined();

    const r = await api.checkin('b_1', 'tok');
    expect(r.booking.status).toBe('waiting');
    expect(headers(calls[2])['X-Booking-Token']).toBe('tok');
  });

  it('sends the host code to host endpoints', async () => {
    const api = createClient({ baseUrl: 'http://10.0.2.2:3000/', fetch: fakeFetch({
      '/api/kit/host/overview': [200, { waiting: [], upcoming: [], events: [], mode: 'demo' }],
      '/api/kit/host/bookings/b_9/admit': [200, { booking: { id: 'b_9', status: 'admitted' } }],
      '/api/kit/host/conference': [200, { settings: { toolbar: ['chat'] } }],
    }) });
    await api.host.overview('demo');
    expect(calls[0].url).toBe('http://10.0.2.2:3000/api/kit/host/overview');
    expect(headers(calls[0])['X-Host-Code']).toBe('demo');
    await api.host.admit('demo', 'b_9');
    expect(calls[1].init.method).toBe('POST');
    expect(headers(calls[1])['X-Host-Code']).toBe('demo');
    await api.host.saveConference('demo', { toolbar: ['chat'], themeColors: false });
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ toolbar: ['chat'], themeColors: false });
  });

  it('encodes path and query parts', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({ '/api/kit/slots': [200, { date: '2026-12-30', timezone: 'UTC', slots: [] }] }) });
    await api.slots('2026-12-30');
    expect(calls[0].url).toBe('http://localhost:3000/api/kit/slots?date=2026-12-30');
    await api.booking('b/../x', 't').catch(() => undefined);
    expect(calls[1].url).toBe('http://localhost:3000/api/kit/bookings/b%2F..%2Fx');
  });

  it('maps API errors to their codes, with the extra fields', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({
      '/api/kit/bookings/b_1/join': [409, { error: 'too_early', message: 'It is too early to join.', startsAt: '2026-12-30T10:00:00Z' }],
      '/api/kit/bookings/b_2/join': [503, { error: 'demo_unavailable', message: 'Demo meetings are switched off.', code: null }],
      '/api/kit/host/overview': [401, { error: 'host_auth', message: 'Sign in with the host code.' }],
    }) });
    const early = await api.join('b_1', 't').catch((e) => e);
    expect(early).toBeInstanceOf(KitApiError);
    expect(early.code).toBe('too_early');
    expect(early.status).toBe(409);
    expect(early.body.startsAt).toBe('2026-12-30T10:00:00Z');
    expect(early.url).toBe('http://localhost:3000/api/kit/bookings/b_1/join');

    const demo = await api.join('b_2', 't').catch((e) => e);
    expect(isDemoUnavailable(demo)).toBe(true);
    expect(demo.message).toBe('Demo meetings are switched off.');

    const auth = await api.host.overview('wrong').catch((e) => e);
    expect(isHostAuth(auth)).toBe(true);
    expect(isUnreachable(auth)).toBe(false);
  });

  it('reports an unreachable server with the URL it tried', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({ '/api/kit/config': new TypeError('Network request failed') }) });
    const e = await api.config().catch((x) => x);
    expect(isUnreachable(e)).toBe(true);
    expect(e.code).toBe('network');
    expect(e.status).toBe(0);
    expect(e.url).toBe('http://localhost:3000/api/kit/config');
    expect(e.message).toContain('http://localhost:3000');
  });

  it('times out a server that never answers', async () => {
    const hang = (url: string, init: RequestInit = {}) => new Promise<Response>((_, reject) => {
      calls.push({ url, init });
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: hang as unknown as typeof fetch, timeoutMs: 20 });
    const e = await api.health().catch((x) => x);
    expect(e.code).toBe('timeout');
    expect(isUnreachable(e)).toBe(true);
  });

  it('explains answers that are not JSON (apiUrl pointing at the wrong server)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({
      '/api/kit/health': [200, '<html>hello</html>'],
      '/api/kit/config': [502, '<html>Bad gateway</html>'],
    }) });
    const notJson = await api.health().catch((x) => x);
    expect(notJson.code).toBe('bad_response');
    const gateway = await api.config().catch((x) => x);
    expect(gateway.code).toBe('http_502');
    expect(gateway.status).toBe(502);
  });
});
