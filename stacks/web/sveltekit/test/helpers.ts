// Test helpers: every test starts in demo mode with the clinic theme and the telehealth use case, an empty store of its
// own and no real HTTP: the live Meet Hour addresses are used, but Meet Hour and Stripe answers are faked per test.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { useKitFiles, type KitConfig } from '$lib/server/kit';
import * as mh from '$lib/server/meethour';
import * as stripe from '$lib/server/stripe';
import { frame } from '$lib/server/pages';
import { fallback as kitApi } from '../src/routes/api/kit/[...path]/+server';
import { POST as meetHourWebhook } from '../src/routes/api/webhooks/meethour/+server';
import { POST as stripeWebhook } from '../src/routes/api/webhooks/stripe/+server';
import Frame from './Frame.svelte';

export const API = 'https://api.meethour.io';
export const DEMO_URL = `${API}/api/v1.2/starter-kits/demo/token`;
export const ORIGIN = 'http://localhost:5173';

const KEYS = ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_API_KEY', 'MEETHOUR_WEBHOOK_SECRET',
  'MEETHOUR_API_BASE', 'MEETHOUR_CONFERENCE_DOMAIN', 'MEETHOUR_SDK_RELEASE', 'MEETHOUR_DEMO_TOKEN_URL', 'HOST_ACCESS_CODE', 'KIT_THEME', 'KIT_USE_CASE',
  'KIT_APP_NAME', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL', 'KIT_TIMEZONE', 'KIT_JOIN_EARLY_MINUTES',
  'KIT_PUBLIC_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'KIT_PRICE', 'KIT_CURRENCY', 'KIT_STORE_PATH'];

export interface Call { url: string; method: string; headers: Record<string, string>; body: any; form?: URLSearchParams }
export const calls: Call[] = [];
let dir = '';

/** A fresh kit for one test: demo mode, clinic × telehealth, its own store and kit.config.json. */
export function setup(config: KitConfig = { theme: 'clinic', useCase: 'telehealth' }): void {
  dir = mkdtempSync(join(tmpdir(), 'kit-test-'));
  for (const k of KEYS) delete process.env[k];
  process.env.KIT_STORE_PATH = join(dir, 'kit-store.json');
  process.env.MEETHOUR_API_BASE = API;
  process.env.MEETHOUR_DEMO_TOKEN_URL = DEMO_URL;
  writeKitConfig(config);
  calls.length = 0;
  fakeMeetHour({});
  fakeStripe(false);
}

export function cleanup(): void {
  if (dir) rmSync(dir, { recursive: true, force: true });
}

/** This test's kit.config.json. */
export function writeKitConfig(config: KitConfig): void {
  const path = join(dir, 'kit.config.json');
  writeFileSync(path, JSON.stringify(config));
  useKitFiles({ config: path });
}

export function liveMode(): void {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 's', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'p', MEETHOUR_API_KEY: 'live-api-key', HOST_ACCESS_CODE: 'live-code' });
}

/** A weekday from tomorrow on (slots are offered on weekdays). */
export function nextWeekday(): string {
  const d = new Date(Date.now() + 86_400_000);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

type Answer = unknown | ((body: any) => unknown);

/** Fake Meet Hour: answers by URL part (an object with optional httpStatus, or a function of the body); calls are recorded. */
export function fakeMeetHour(answers: Record<string, Answer>): void {
  mh.setFetch((async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    const answer = key ? answers[key] : { success: false, message: 'no fake', httpStatus: 500 };
    const value = (typeof answer === 'function' ? answer(body) : answer) as any;
    return new Response(JSON.stringify(value), { status: value?.httpStatus ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
}

/** Fake Stripe: Checkout Sessions are created as cs_test_1; asking for one answers paid or unpaid. */
export function fakeStripe(paid: boolean): void {
  stripe.setStripeFetch((async (url: string | URL | Request, init?: RequestInit) => {
    const form = init?.body ? new URLSearchParams(String(init.body)) : undefined;
    calls.push({ url: String(url), method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: null, form });
    if (String(url).endsWith('/v1/checkout/sessions')) return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    return new Response(JSON.stringify({ id: 'cs_test_1', payment_status: paid ? 'paid' : 'unpaid' }), { status: 200 });
  }) as typeof fetch);
}

/** A demo token answer like the portal's (and scripts/verify/mock-demo-token.mjs): a JWT whose moderator flag follows the role. */
export function demoAnswer(body: any) {
  const moderator = body.role === 'host';
  const payload = Buffer.from(JSON.stringify({ context: { user: { name: body.name, moderator } }, moderator, room: body.meeting_id ?? 'MH26123099' })).toString('base64url');
  return {
    success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`, domain: 'meethour.io', api_key: 'key',
    starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
  };
}

/** context.user.moderator of a JWT (what scripts/smoke.mjs checks). */
export function isModerator(jwt: string): boolean | undefined {
  try {
    return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')).context?.user?.moderator;
  } catch {
    return undefined;
  }
}

// ---- The kit's HTTP routes, called like SvelteKit calls them -------------------------------------------------------

/** A cookie jar standing in for SvelteKit's event.cookies (kept across calls of one test). */
export function jar() {
  const values = new Map<string, string>();
  const set: { name: string; value: string; opts: any }[] = [];
  const cookies = {
    get: (name: string) => values.get(name),
    getAll: () => [...values].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, opts: any) => { values.set(name, value); set.push({ name, value, opts }); },
    delete: (name: string, opts: any) => { values.delete(name); set.push({ name, value: '', opts }); },
    serialize: () => '',
  } as unknown as Cookies;
  return { cookies, values, set };
}

export interface Answered { status: number; json: any; headers: Headers }

/** Call a route handler with a request: path under the site root, JSON body, headers and a cookie jar. */
export async function request(method: string, path: string, o: { body?: unknown; raw?: string; headers?: Record<string, string>; cookies?: ReturnType<typeof jar> } = {}): Promise<Answered> {
  const url = new URL(path, ORIGIN);
  const body = o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body));
  const req = new Request(url, { method, headers: { 'Content-Type': 'application/json', ...(o.headers ?? {}) }, body });
  const cookies = o.cookies ?? jar();
  // event.fetch: relative URLs reach the kit's own routes (as SvelteKit does on the server).
  const ownFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const r = await request(init?.method ?? 'GET', String(input), { raw: init?.body ? String(init.body) : undefined, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    return new Response(JSON.stringify(r.json), { status: r.status });
  }) as typeof fetch;
  const event = { request: req, url, params: {} as Record<string, string>, cookies: cookies.cookies, fetch: ownFetch } as unknown as RequestEvent;
  let handler;
  if (url.pathname.startsWith('/api/kit/')) {
    (event.params as Record<string, string>).path = url.pathname.slice('/api/kit/'.length);
    handler = kitApi;
  } else if (url.pathname === '/api/webhooks/meethour') handler = meetHourWebhook;
  else if (url.pathname === '/api/webhooks/stripe') handler = stripeWebhook;
  else throw new Error(`no route for ${path}`);
  const res = await handler(event as any);
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, headers: res.headers };
}

// ---- Pages, rendered on the server like SvelteKit renders them -----------------------------------------------------

/** A page inside the page frame, as HTML (head and body). data = the page's load data; the frame's is added. */
export function renderPage(Page: any, data: Record<string, unknown>): { head: string; body: string; html: string } {
  const all = { ...frame(), ...data };
  const out = render(Frame, { props: { Page, data: all } });
  return { head: out.head, body: out.body, html: out.head + out.body };
}

/** The page's #kit-data JSON (what static/js/*.js reads). */
export function kitData(html: string): any {
  const m = html.match(/<script type="application\/json" id="kit-data">(.*?)<\/script>/s);
  return m ? JSON.parse(m[1]) : null;
}

/** Text as Svelte writes it into a page (& and < escaped). */
export function html(text: string): string {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
}
