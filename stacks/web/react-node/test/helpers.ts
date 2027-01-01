// Shared test setup: a fresh store per test, demo mode, a fake Meet Hour / Stripe HTTP client, and the kit API server on
// a free port.
import { afterEach, beforeEach } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as mh from '../server/lib/meethour';
import * as stripe from '../server/lib/stripe';
import { createApp } from '../server/app';
import { setListenPort } from '../server/listen';

export const ROOT = process.cwd();
export const calls: { url: string; method: string; body: any; headers: Record<string, string> }[] = [];
const ENV = ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_WEBHOOK_SECRET', 'HOST_ACCESS_CODE',
  'KIT_THEME', 'KIT_USE_CASE', 'KIT_TIMEZONE', 'KIT_PUBLIC_URL', 'KIT_PRICE', 'KIT_CURRENCY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
  'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL', 'KIT_APP_NAME', 'MEETHOUR_CONFERENCE_DOMAIN'];

let dir = '';
export function setupKit() {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kit-'));
    process.env.KIT_STORE_PATH = join(dir, 'store.json');
    for (const k of ENV) delete process.env[k];
    calls.length = 0;
    fakeFetch({});
  });
  afterEach(() => {
    process.chdir(ROOT);
    rmSync(dir, { recursive: true, force: true });
  });
}

export function liveMode() {
  process.env.MEETHOUR_CLIENT_ID = 'id';
  process.env.MEETHOUR_CLIENT_SECRET = 'secret';
  process.env.MEETHOUR_USERNAME = 'owner@example.com';
  process.env.MEETHOUR_PASSWORD = 'pw';
}

/** Run with another kit.config.json (a copy of the kit folder in a temporary working folder). */
export function useKitConfig(config: Record<string, unknown>) {
  const work = join(dir, 'work');
  mkdirSync(join(work, 'kit'), { recursive: true });
  copyFileSync(join(ROOT, 'kit/catalog.json'), join(work, 'kit/catalog.json'));
  writeFileSync(join(work, 'kit.config.json'), JSON.stringify({ theme: 'clinic', useCase: 'telehealth', ...config }));
  process.chdir(work);
}

type Answer = unknown | ((body: any, url: string) => unknown);
/** Answers by URL part: { 'getjwt': { success: true, jwt: 'x' } }; an answer may carry status. Both HTTP clients. */
export function fakeFetch(answers: Record<string, Answer>) {
  const f = (async (url: string, init?: RequestInit) => {
    const raw = init?.body ? String(init.body) : '';
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = Object.fromEntries(new URLSearchParams(raw)); }
    calls.push({ url: String(url), method: init?.method ?? 'GET', body, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    const a = key ? answers[key] : { success: false, message: 'no fake', status: 500 };
    const answer: any = typeof a === 'function' ? (a as (b: any, u: string) => unknown)(body, String(url)) : a;
    return new Response(JSON.stringify(answer), { status: answer?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  mh.setFetch(f);
  stripe.setStripeFetch(f);
}

export const demoAnswer = (body: any) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `jwt-${body.role}`, domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

/** A weekday in the future (tomorrow, or Monday after a weekend). */
export function nextWeekday(): string {
  const d = new Date(Date.now() + 86_400_000);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The kit server (API + pages) on a free port, with index.html as the page template. */
export async function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const template = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const app = createApp({ template: async () => template, assets: [] });
  const server: Server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const port = (server.address() as AddressInfo).port;
  setListenPort(port);
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(() => r())) };
}
