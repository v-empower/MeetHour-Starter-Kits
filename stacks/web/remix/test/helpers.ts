// Test helpers: a fresh JSON store and settings per test, a fake HTTP client standing in for Meet Hour, the demo token
// service and Stripe, the kit API called through its resource routes with plain Requests, and pages rendered on the
// server with React Router's static handler (the route modules' own loaders, actions and components).
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { createStaticHandler, createStaticRouter, StaticRouterProvider, type RouteObject } from 'react-router';
import * as mh from '../app/.server/meethour';
import * as stripe from '../app/.server/stripe';
import { hostCookieValue } from '../app/.server/service';
import * as apiKit from '../app/routes/api.kit';
import * as hookMeetHour from '../app/routes/api.webhooks.meethour';
import * as hookStripe from '../app/routes/api.webhooks.stripe';
import * as root from '../app/root';
import * as home from '../app/routes/home';
import * as book from '../app/routes/book';
import * as waiting from '../app/routes/waiting';
import * as visit from '../app/routes/visit';
import * as host from '../app/routes/host';
import * as hostSession from '../app/routes/host-session';
import * as notFound from '../app/routes/not-found';

export const BASE = 'http://localhost:3000';
const KEYS = ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_API_KEY', 'MEETHOUR_WEBHOOK_SECRET',
  'HOST_ACCESS_CODE', 'KIT_THEME', 'KIT_USE_CASE', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL', 'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET', 'KIT_PRICE', 'KIT_CURRENCY', 'KIT_PUBLIC_URL', 'MEETHOUR_DEMO_TOKEN_URL', 'KIT_TIMEZONE'];

export interface Call { url: string; method: string; body: any; form?: URLSearchParams; headers: Record<string, string> }
export const calls: Call[] = [];

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A JWT shaped like Meet Hour's (context.user.moderator), signed with a test key. */
export function fakeJwt(moderator: boolean, extra: Record<string, unknown> = {}): string {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ context: { user: { id: randomBytes(3).toString('hex'), moderator } }, moderator, ...extra });
  return `${head}.${body}.${createHmac('sha256', 'test').update(`${head}.${body}`).digest('base64url')}`;
}
export const claims = (jwt: string) => JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'));

/** The demo token service's answer: one meeting id per demo meeting, a role token (host → moderator). */
export const demoAnswer = (body: any) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: fakeJwt(body.role === 'host'), domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

type Answer = unknown | ((body: any) => unknown);

/** Meet Hour (and the demo token service): the first answer whose key is part of the URL; httpStatus sets the status. */
export function fakeMeetHour(answers: Record<string, Answer>) {
  mh.setFetch((async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), method: init?.method ?? 'GET', body, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    const answer = key ? answers[key] : { success: false, message: 'no fake' };
    const value = typeof answer === 'function' ? (answer as (b: any) => any)(body) : answer;
    return new Response(JSON.stringify(value), { status: (value as { httpStatus?: number })?.httpStatus ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
}

/** Stripe: Checkout Sessions are created; reading one says paid or not. */
export function fakeStripe(paid = false) {
  stripe.setStripeFetch((async (url: string | URL | Request, init?: RequestInit) => {
    const form = init?.body ? new URLSearchParams(String(init.body)) : undefined;
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: null, form, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    if (String(url).endsWith('/v1/checkout/sessions')) return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    return new Response(JSON.stringify({ id: 'cs_test_1', payment_status: paid ? 'paid' : 'unpaid' }), { status: 200 });
  }) as typeof fetch);
}

export const live = () => {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 's', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'p', HOST_ACCESS_CODE: 'host-code' });
};

/** A weekday from tomorrow on (slots are offered on weekdays). */
export const nextWeekday = () => new Date(Date.now() + 86_400_000 * (new Date().getUTCDay() >= 5 ? 8 - new Date().getUTCDay() : 1)).toISOString().slice(0, 10);

/** A fresh store, the default settings (clinic × telehealth, demo mode) and fakes that answer nothing, per test. */
export function useKit() {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kit-remix-'));
    for (const k of KEYS) delete process.env[k];
    process.env.KIT_STORE_PATH = join(dir, 'store.json');
    // The webhook test posts to the server's own port: nothing listens on port 1, so it is checked in-process.
    process.env.PORT = '1';
    calls.length = 0;
    fakeMeetHour({ 'starter-kits/demo/token': demoAnswer });
    fakeStripe(false);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
}

export const hostCookie = () => `kit_host=${hostCookieValue()}`;

export interface Answered { status: number; json: any; headers: Headers }

/** The kit API through its resource routes: /api/kit/*, /api/webhooks/meethour, /api/webhooks/stripe. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answered> {
  const raw = typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body);
  const request = new Request(BASE + path, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: raw });
  const args = { request, params: {} as Record<string, string>, context: {} } as any;
  let res: Response;
  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith('/api/kit/')) {
    args.params['*'] = pathname.slice('/api/kit/'.length);
    res = await (method === 'GET' ? apiKit.loader(args) : apiKit.action(args));
  } else if (pathname === '/api/webhooks/meethour') res = await hookMeetHour.action(args);
  else if (pathname === '/api/webhooks/stripe') res = await hookStripe.action(args);
  else throw new Error(`not an API path: ${path}`);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers };
}

const page = (m: any, extra: Partial<RouteObject> = {}): RouteObject => ({ loader: m.loader, action: m.action, Component: m.default, ...extra } as RouteObject);

/** The app's routes (app/routes.ts) as route objects, for the static handler. */
export const routes: RouteObject[] = [{
  id: 'root', path: '/', loader: root.loader as any, Component: root.default, ErrorBoundary: root.ErrorBoundary,
  children: [
    page(home, { index: true }),
    page(book, { path: 'book' }),
    page(waiting, { path: 'visit/:id/waiting' }),
    page(visit, { path: 'visit/:id' }),
    page(host, { path: 'host' }),
    page(hostSession, { path: 'host/session/:id', id: 'host-session' }),
    page(hostSession, { path: 'host/session/:id/observe', id: 'host-observe' }),
    page(notFound, { path: '*' }),
  ],
}];

export interface Rendered { status: number; html: string; location?: string | null; headers?: Headers }

/** A page as the server renders it (GET), or a form post to its action (POST with form fields). */
export async function render(path: string, opts: { cookie?: string; form?: Record<string, string> } = {}): Promise<Rendered> {
  const handler = createStaticHandler(routes);
  const headers: Record<string, string> = { Accept: 'text/html' };
  if (opts.cookie) headers.Cookie = opts.cookie;
  const request = new Request(BASE + path, opts.form
    ? { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(opts.form).toString() }
    : { headers });
  const context = await handler.query(request);
  if (context instanceof Response) return { status: context.status, html: '', location: context.headers.get('Location'), headers: context.headers };
  const router = createStaticRouter(handler.dataRoutes, context);
  const html = renderToString(createElement(StaticRouterProvider, { router, context }));
  return { status: context.statusCode, html, headers: new Headers(context.actionHeaders?.[Object.keys(context.actionHeaders ?? {})[0]] ?? {}) };
}

/** Text as React writes it into HTML (for "the page shows this text"). */
export const html = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
