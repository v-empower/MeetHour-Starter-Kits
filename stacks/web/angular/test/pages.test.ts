// The pages as the built server renders them (npm test builds first: ng build → dist/). Each scenario starts
// node dist/server/server.mjs with its own .env values, like docker compose does.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { stackDir } from './helpers';

const server = join(stackDir, 'dist/server/server.mjs');
const catalog = JSON.parse(readFileSync(join(stackDir, 'kit/catalog.json'), 'utf8'));
const clinic = catalog.themes.find((t: any) => t.key === 'clinic');

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

function get(port: number, path: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, method, headers: { Accept: 'text/html', ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text, headers: res.headers }));
    }).on('error', reject).end();
  });
}

async function start(env: Record<string, string>) {
  if (!existsSync(server)) throw new Error('Build the app first (ng build): dist/server/server.mjs is missing.');
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), 'kit-pages-'));
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MEETHOUR_|KIT_|STRIPE_|HOST_ACCESS_CODE)/.test(k)));
  const child: ChildProcess = spawn(process.execPath, [server], { cwd: stackDir, env: { ...clean, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1', KIT_STORE_PATH: join(dir, 'store.json'), ...env }, stdio: 'pipe' });
  for (let i = 0; i < 100; i++) {
    try { if ((await get(port, '/api/kit/health')).status === 200) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { port, stop: () => { child.kill(); rmSync(dir, { recursive: true, force: true }); } };
}

describe('pages rendered on the server (telehealth × clinic)', () => {
  let kit: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => { kit = await start({}); });
  afterAll(() => kit?.stop());

  it('renders every page with the theme colours, texts, title and description', async () => {
    const pages: [string, string][] = [['/', 'Clinic'], ['/book', 'Book · Clinic'], ['/visit/b_x/waiting?t=abc', 'Waiting room · Clinic'], ['/visit/b_x?t=abc', 'Video call · Clinic'],
      ['/host', 'Host dashboard · Clinic'], ['/host?tab=settings', 'Host dashboard · Clinic'], ['/host/session/s_x', 'Host · Clinic']];
    for (const [path, title] of pages) {
      const r = await get(kit.port, path);
      expect(r.status, path).toBe(200);
      expect(r.text).toContain(`<title>${title}</title>`);
      expect(r.text).toContain(`<meta name="description" content="${clinic.texts.text2}">`);
      expect(r.text).toContain(':root{--primary:#0f766e;');
      expect(r.text).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
      expect(r.text).toContain(":root[data-scheme=\"dark\"]{");
      expect(r.text).toContain("localStorage.getItem('kit-scheme')");
      expect(r.text).toContain('<a href="#main" class="skip">Skip to content</a>');
      expect(r.text).toContain('Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash');
      expect(r.text).toContain('<script id="ng-state" type="application/json">');
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });

  it('puts the hero, features, steps and call to action on the home page', async () => {
    const { text } = await get(kit.port, '/');
    expect(text).toContain(`<h1>${clinic.texts.text1}</h1>`);
    expect(text).toContain('style="background-image: url(/themes/clinic.jpg);"');
    expect(text).toContain('● Demo mode: sample data and a 10-minute test meeting');
    expect(text).toContain('class="feather feather-heart"');
    expect(text).toContain('Book a video visit →');
    expect(text).toContain('href="/book"');
    expect(text).toContain('<h2>How it works</h2>');
    expect(text).toContain(clinic.texts.features[0][0]);
  });

  it('answers unknown pages with a themed 404', async () => {
    const r = await get(kit.port, '/no-such-page');
    expect(r.status).toBe(404);
    expect(r.text).toContain('This page could not be found');
    expect(r.text).toContain('<title>Not found · Clinic</title>');
  });

  it('renders for any host name (a LAN address, a domain) and ignores forwarded hosts', async () => {
    expect((await get(kit.port, '/', { Host: 'kit.example.com' })).status).toBe(200);
    expect((await get(kit.port, '/book', { Host: '192.168.1.20:4200', 'X-Forwarded-Host': 'evil.example.com' })).status).toBe(200);
  });

  it('posts the webhook test to its own listening address, whatever the Host header says', async () => {
    const r = await get(kit.port, '/api/kit/host/webhook-test', { 'X-Host-Code': 'demo', Host: 'kit.example.com:9' }, 'POST');
    expect(r.status).toBe(200);
    expect(JSON.parse(r.text).event).toMatchObject({ type: 'test', verified: true });
  });

  it('serves the kit API, the theme photos and the host page sign-in from the same server', async () => {
    expect(JSON.parse((await get(kit.port, '/api/kit/health')).text)).toMatchObject({ ok: true, theme: 'clinic' });
    const photo = await get(kit.port, '/themes/clinic.jpg');
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/jpeg');
    const cookie = createHash('sha256').update('demo:meethour-kit-host').digest('hex');
    expect((await get(kit.port, '/host', { Cookie: `kit_host=${cookie}` })).status).toBe(200);
  });
});

describe('pages follow the use case and the brand', () => {
  it('support: the header links to the queue', async () => {
    const kit = await start({ KIT_USE_CASE: 'support', KIT_THEME: 'tech' });
    try {
      const { text } = await get(kit.port, '/');
      const support = catalog.useCases.support;
      expect(text).toMatch(new RegExp(`<nav[^]*href="/book"[^>]*>${support.copy.cta}</a>[^]*</nav>`));
      expect(text).toMatch(new RegExp(`href="/host"[^>]*>${support.hostLabel}</a>`));
    } finally { kit.stop(); }
  });

  it('live shopping: no booking link, the shop on the home page', async () => {
    const kit = await start({ KIT_USE_CASE: 'live-shopping' });
    try {
      const { text } = await get(kit.port, '/');
      expect(text).not.toMatch(/<nav[^]*href="\/book"[^]*<\/nav>/);
      expect(text).toContain('<section id="shop" class="section">'); // the products load in the browser
    } finally { kit.stop(); }
  });

  it('white-label: no "Video meetings by Meet Hour" line', async () => {
    const kit = await start({ KIT_USE_CASE: 'white-label', MEETHOUR_CLIENT_ID: '', KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Video', KIT_BRAND_PRIMARY: '#7c3aed' });
    try {
      const { text } = await get(kit.port, '/');
      expect(text).not.toContain('Video meetings by');
      expect(text).toContain('<span>Photo: Unsplash</span>');
      expect(text).toContain('<title>Acme Video</title>');
      expect(text).toContain('--primary:#7c3aed;');
    } finally { kit.stop(); }
  });
});
