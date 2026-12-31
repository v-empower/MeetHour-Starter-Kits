// Test helpers: a fresh JSON store and the kit's settings per test, the kit API called with plain Web Requests (the same
// function the Astro endpoint calls), the pages rendered with Astro's container API, and a fake HTTP client standing in
// for Meet Hour, the demo token service and Stripe.
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach } from 'vitest';
import { handleKitApi, handleMeetHourWebhook, handleStripeWebhook } from '../src/lib/server/api';
import { setFetch } from '../src/lib/server/http';
import { forgetToken } from '../src/lib/server/meethour';

export const BASE = 'http://localhost:4321';

export interface Call { url: string; method: string; body: any; headers: Record<string, string> }
type Answer = { status?: number; json: unknown } | ((call: Call) => { status?: number; json: unknown });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A JWT shaped like Meet Hour's (context.user.moderator), signed with a test key. */
export function fakeJwt(moderator: boolean, extra: Record<string, unknown> = {}): string {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ context: { user: { id: randomBytes(3).toString('hex'), moderator } }, moderator, ...extra });
  return `${head}.${body}.${createHmac('sha256', 'test').update(`${head}.${body}`).digest('base64url')}`;
}
export const claims = (jwt: string) => JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'));

/** The fake HTTP client: records every call and answers like Meet Hour, the demo token service and Stripe. */
export class FakeHttp {
  calls: Call[] = [];
  private overrides: [RegExp, Answer][] = [];
  private meetings = new Map<string, number>();

  /** Answer calls whose URL matches with this instead (latest first). */
  on(pattern: RegExp, answer: Answer): this {
    this.overrides.unshift([pattern, answer]);
    return this;
  }

  reset(): void {
    this.calls = [];
    this.overrides = [];
    this.meetings.clear();
  }

  /** Calls whose URL contains the text. */
  to(part: string): Call[] {
    return this.calls.filter((c) => c.url.includes(part));
  }

  fetch = async (input: any, init: any = {}): Promise<Response> => {
    const url = String(input);
    const raw = typeof init.body === 'string' ? init.body : '';
    let body: any;
    try { body = JSON.parse(raw); } catch { body = Object.fromEntries(new URLSearchParams(raw)); }
    const call: Call = { url, method: init.method ?? 'GET', body, headers: init.headers ?? {} };
    this.calls.push(call);
    // The host's webhook test posts to the kit's own receiver: answer it in-process.
    if (url.endsWith('/api/webhooks/meethour')) return handleMeetHourWebhook(new Request(url, { method: 'POST', headers: init.headers, body: raw }));
    const own = this.overrides.find(([re]) => re.test(url));
    const a = own ? (typeof own[1] === 'function' ? own[1](call) : own[1]) : this.answer(call);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };

  private answer(c: Call): { status?: number; json: unknown } {
    const u = c.url;
    if (u.includes('/starter-kits/demo/token')) {
      if (c.body.meeting_id && !(this.meetings.get(c.body.meeting_id)! > Date.now())) return { status: 404, json: { success: false, reason: 'unknown_meeting', message: 'This demo meeting has ended.' } };
      const room = c.body.meeting_id || `Demo${randomBytes(3).toString('hex')}`;
      const expires = this.meetings.get(room) ?? Date.now() + 10 * 60_000;
      this.meetings.set(room, expires);
      return { json: { success: true, meeting_id: room, passcode: '', jwt: fakeJwt(c.body.role === 'host', { room }), domain: 'meethour.io', api_key: null, expires_at: new Date(expires).toISOString() } };
    }
    if (u.endsWith('/oauth/token')) return { json: { access_token: 'access-1', expires_in: 3600 } };
    if (u.endsWith('/meeting/schedulemeeting')) return { json: { success: true, data: { meeting_id: `MHR${randomBytes(3).toString('hex')}`, passcode: c.body.passcode } } };
    if (u.endsWith('/getjwt')) return { json: { success: true, jwt: fakeJwt(c.body.is_host === 1) } };
    if (u.endsWith('/webinar/schedule')) return { json: { success: true, room: `WEB${randomBytes(3).toString('hex')}` } };
    if (u.endsWith('/webinar/registrants/create')) return { json: { success: true } };
    if (u.endsWith('/webinar/token')) return { json: { success: true, jwt: fakeJwt(c.body.role === 'moderator') } };
    if (u.endsWith('/customer/contacts')) return { json: { success: true, contacts: [{ id: 7, first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' }] } };
    if (u.endsWith('/customer/videorecordinglist')) return { json: { success: true, meeting_recordings: [{ recording_name: 'Visit', recording_date: '2026-12-30', duration: '00:20:00', meeting_id: 'MHR1' }] } };
    if (u.includes('api.stripe.com/v1/checkout/sessions') && c.method === 'POST') {
      const id = `cs_test_${randomBytes(4).toString('hex')}`;
      return { json: { id, url: `https://checkout.stripe.com/c/pay/${id}` } };
    }
    if (u.includes('api.stripe.com/v1/checkout/sessions/')) return { json: { id: u.split('/').pop(), payment_status: 'unpaid' } };
    return { status: 404, json: { success: false, message: `No fake answer for ${u}` } };
  }
}

export const http = new FakeHttp();

const KEYS = /^(MEETHOUR_|KIT_|STRIPE_|HOST_ACCESS_CODE$|PORT$)/;
let dir = '';

/** The settings a test starts from: demo mode, the clinic theme with the telehealth use case, a fresh store. */
export function reset(extra: Record<string, string> = {}): void {
  for (const k of Object.keys(process.env)) if (KEYS.test(k)) delete process.env[k];
  Object.assign(process.env, { KIT_STORE_PATH: join(dir, `store-${randomBytes(4).toString('hex')}.json`), KIT_THEME: 'clinic', KIT_USE_CASE: 'telehealth', ...extra });
  http.reset();
  forgetToken();
}

/** Live mode: a Meet Hour account in .env. */
export const LIVE = { MEETHOUR_CLIENT_ID: 'client', MEETHOUR_CLIENT_SECRET: 'secret', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'pw', MEETHOUR_API_KEY: 'api-key', HOST_ACCESS_CODE: 'host-code', MEETHOUR_WEBHOOK_SECRET: 'whsec' };

/** Every test file: a temp folder, the fake HTTP client, and the default settings before each test. */
export function useKit(): void {
  beforeEach(() => {
    dir ||= mkdtempSync(join(tmpdir(), 'kit-astro-'));
    setFetch(http.fetch as typeof fetch);
    reset();
  });
  afterEach(() => {
    setFetch();
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });
}

export interface ApiAnswer { status: number; json: any; headers: Headers }

/** Call the kit API: method, path under the site (/api/kit/..., /api/webhooks/...), JSON body, headers. */
export async function api(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<ApiAnswer> {
  const raw = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const req = new Request(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: raw });
  const res = path.startsWith('/api/webhooks/meethour') ? await handleMeetHourWebhook(req)
    : path.startsWith('/api/webhooks/stripe') ? await handleStripeWebhook(req)
      : await handleKitApi(req, path.replace(/^\/api\/kit\/?/, '').split('?')[0]);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, headers: res.headers };
}

/** The host's headers: the host code (as the mobile app sends it). */
export const asHost = (code = 'demo') => ({ 'X-Host-Code': code });

/** A booking for the current use case's flow: { booking, session, guestToken }. */
export async function book(input: Record<string, unknown> = {}) {
  const flow = (await api('GET', '/api/kit/config')).json.useCase.flow;
  let extra: Record<string, unknown> = {};
  if (flow === 'one_to_one') {
    for (let d = 1; d <= 7 && !extra.startsAt; d++) {
      const day = new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      const slot = (await api('GET', `/api/kit/slots?date=${day}`)).json.slots.find((s: any) => s.available);
      if (slot) extra = { startsAt: slot.startsAt };
    }
  } else if (flow === 'group' || flow === 'webinar') {
    let sessions = (await api('GET', '/api/kit/sessions')).json.sessions;
    if (!sessions.length) {
      await api('POST', '/api/kit/host/sessions', { title: 'Class', startsAt: new Date(Date.now() + 3_600_000).toISOString(), durationMin: 45, capacity: 20 }, asHost(process.env.HOST_ACCESS_CODE || 'demo'));
      sessions = (await api('GET', '/api/kit/sessions')).json.sessions;
    }
    extra = { sessionId: sessions[0].id };
  }
  const r = await api('POST', '/api/kit/bookings', { name: 'Jordan Reyes', email: 'jordan@example.com', ...extra, ...input });
  if (r.status !== 201) throw new Error(`booking failed: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json as { booking: any; session: any; guestToken: string };
}

let container: AstroContainer | null = null;

/** Render a page with Astro's container API: { status, html }. */
export async function render(page: AstroComponentFactory, url = '/', params: Record<string, string> = {}): Promise<{ status: number; html: string }> {
  container ??= await AstroContainer.create();
  const res = await container.renderToResponse(page, { request: new Request(BASE + url), params });
  return { status: res.status, html: await res.text() };
}

/** Text as Astro writes it in HTML (&, <, >, " and ' escaped). */
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The page's #kit-data JSON. */
export function pageData(html: string): any {
  const m = html.match(/<script type="application\/json" id="kit-data">([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]) : null;
}
