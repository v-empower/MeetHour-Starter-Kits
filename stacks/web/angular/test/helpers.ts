// Shared test setup: a fresh store per test, demo mode, a fake HTTP client for Meet Hour / Stripe, and the kit API on
// a random local port.
import { afterEach, beforeEach } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import express from 'express';
import * as mh from '../src/server/meethour';
import { kitApi, meetHourWebhook, stripeWebhook } from '../src/server/api';

export const stackDir = process.cwd();
export const calls: { url: string; method: string; body: any; headers: Record<string, string> }[] = [];
let dir = '';

const ENV_KEYS = Object.keys(process.env).filter((k) => /^(MEETHOUR_|KIT_|STRIPE_|HOST_ACCESS_CODE)/.test(k));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kit-test-'));
  for (const k of [...ENV_KEYS, 'MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_WEBHOOK_SECRET',
    'KIT_THEME', 'KIT_USE_CASE', 'KIT_PRICE', 'KIT_CURRENCY', 'KIT_PUBLIC_URL', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL',
    'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'HOST_ACCESS_CODE', 'MEETHOUR_DEMO_TOKEN_URL']) delete process.env[k];
  process.env['KIT_STORE_PATH'] = join(dir, 'store.json');
  calls.length = 0;
  mh.setFetch((async () => { throw new Error('no network in tests'); }) as typeof fetch);
});

afterEach(() => {
  process.chdir(stackDir);
  rmSync(dir, { recursive: true, force: true });
});

export function liveMode() {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 'secret', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'pw' });
}

type Answer = unknown | ((body: any, url: string) => unknown);

/** Answers by URL part; an answer with `status` is sent with that HTTP status. */
export function fakeFetch(answers: Record<string, Answer>) {
  mh.setFetch((async (url: string, init?: RequestInit) => {
    const raw = init?.body ? String(init.body) : '';
    const type = (init?.headers as Record<string, string> | undefined)?.['Content-Type'] ?? '';
    const body = !raw ? null : type.includes('x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw);
    calls.push({ url: String(url), method: init?.method ?? 'GET', body, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    let answer: any = key ? answers[key] : { success: false, message: 'no fake' };
    if (typeof answer === 'function') answer = answer(body, String(url));
    return new Response(JSON.stringify(answer), { status: answer?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
}

export const demoAnswer = (body: any) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `jwt-${body.role}`, domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

/** Run with another kit.config.json (and the same catalog) from a temporary kit folder. */
export function withKitConfig(config: Record<string, unknown>) {
  const project = join(dir, 'project');
  mkdirSync(join(project, 'kit'), { recursive: true });
  copyFileSync(join(stackDir, 'kit/catalog.json'), join(project, 'kit/catalog.json'));
  writeFileSync(join(project, 'kit.config.json'), JSON.stringify(config));
  process.chdir(project);
}

export function tempDir() {
  return dir;
}

/** A weekday after tomorrow-ish with free slots (UTC). */
export function nextWeekday(offsetDays = 1): string {
  let d = new Date(Date.now() + offsetDays * 86_400_000);
  while ([0, 6].includes(d.getUTCDay())) d = new Date(d.getTime() + 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** The kit API (and both webhook receivers) on a random local port. */
export async function startApi() {
  const app = express();
  let port = 0;
  app.use('/api/kit', kitApi(() => `http://127.0.0.1:${port}`));
  app.use('/api/webhooks/meethour', meetHourWebhook());
  app.use('/api/webhooks/stripe', stripeWebhook());
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  // node:http rather than fetch, so tests can send any Host header.
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; json: any; text: string; headers: Headers }>((resolve, reject) => {
      const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
      const req = request(base + path, { method, headers: { 'Content-Type': 'application/json', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          let json: any = null;
          try { json = JSON.parse(text); } catch { /* not JSON */ }
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h.set(k, Array.isArray(v) ? v.join(', ') : String(v));
          resolve({ status: res.statusCode ?? 0, json, text, headers: h });
        });
      });
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  return { base, call, close: () => new Promise<void>((r) => server.close(() => r())) };
}
