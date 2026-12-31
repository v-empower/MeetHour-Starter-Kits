// Shared test set-up: a fresh store per test, demo mode, and fake HTTP clients for Meet Hour and Stripe that record
// every request.
import { afterEach, beforeEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as mh from '../server/lib/meethour';
import * as stripe from '../server/lib/stripe';

export const calls: { url: string; body: any; headers: Record<string, string> }[] = [];

const ENV = ['MEETHOUR_CONFERENCE_DOMAIN', 'MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_WEBHOOK_SECRET', 'HOST_ACCESS_CODE', 'KIT_THEME',
  'KIT_USE_CASE', 'KIT_PUBLIC_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'KIT_PRICE', 'KIT_CURRENCY', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT'];

let dir = '';
export function useFreshKit() {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kit-'));
    process.env.KIT_STORE_PATH = join(dir, 'store.json');
    for (const k of ENV) delete process.env[k];
    calls.length = 0;
    fake({});
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });
}

export function live() {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 's', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'p' });
}

type Answer = Record<string, unknown> | ((body: any, url: string) => Record<string, unknown>);

/** Answers by URL part ("getjwt", "checkout/sessions" ...); { status } in an answer sets the HTTP status. */
export function fake(answers: Record<string, Answer>) {
  const f = (async (url: string, init?: RequestInit) => {
    const raw = init?.body ? String(init.body) : '';
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = Object.fromEntries(new URLSearchParams(raw)); }
    calls.push({ url: String(url), body, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(answers).sort((a, b) => b.length - a.length).find((k) => String(url).includes(k));
    const answer = key ? answers[key] : { success: false, message: 'no fake' };
    const value = typeof answer === 'function' ? answer(body, String(url)) : answer;
    return new Response(JSON.stringify(value), { status: Number(value?.status ?? 200), headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  mh.setFetch(f);
  stripe.setStripeFetch(f);
}

export const demoAnswer = (body: any) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `jwt-${body.role}`, domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

/** A weekday at least a day ahead (slots are weekdays, future only). */
export function nextWeekday(): string {
  const d = new Date(Date.now() + 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
