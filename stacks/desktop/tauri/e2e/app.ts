// The app window for the window tests: starts the debug build made with `npm run e2e:build` (feature `e2e`) against the
// test kit server (e2e/kit-server.mjs), and drives the window through its control port on 127.0.0.1: run a script in
// the page, wait for an element, click, type, snapshot. One app and one kit server for the whole run.
//   KIT_APP_BINARY      the app binary (default: <CARGO_TARGET_DIR or src-tauri/target>/debug/meethour-starter-kit)
//   KIT_E2E_PORT        the control port (default 5035); KIT_TEST_SERVER_PORT the kit server's (default 5033)
//   SHOT                a folder for the snapshots (default test-results/shots)
import { test as base, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTROL = Number(process.env.KIT_E2E_PORT || 5035);
const SERVER = Number(process.env.KIT_TEST_SERVER_PORT || 5033);
export const SERVER_URL = `http://localhost:${SERVER}`;
const binary = process.env.KIT_APP_BINARY || join(process.env.CARGO_TARGET_DIR || join(root, 'src-tauri', 'target'), 'debug', 'meethour-starter-kit');
const shots = process.env.SHOT || join(root, 'test-results', 'shots');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class AppWindow {
  /** Run a script (the body of an async function) in the window; answers its JSON result. */
  async eval<T = unknown>(script: string): Promise<T> {
    const res = await fetch(`http://127.0.0.1:${CONTROL}/eval`, { method: 'POST', body: script });
    const out = (await res.json()) as { ok: boolean; value: string };
    if (!out.ok) throw new Error(`in the window: ${out.value}`);
    return JSON.parse(out.value) as T;
  }

  /** Run a script without waiting (one that reloads the page). */
  async fire(script: string): Promise<void> {
    await fetch(`http://127.0.0.1:${CONTROL}/eval?nowait=1`, { method: 'POST', body: script });
  }

  /** Wait until a script's result is truthy; answers it. */
  async waitFor<T>(script: string, what: string, timeout = 15_000): Promise<T> {
    const until = Date.now() + timeout;
    let last: unknown = null;
    while (Date.now() < until) {
      try {
        last = await this.eval<T>(script);
        if (last) return last as T;
      } catch (e) {
        last = e;
      }
      await sleep(150);
    }
    throw new Error(`timed out waiting for ${what} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
  }

  /** Wait for an element; answers its text. */
  text(selector: string, timeout?: number): Promise<string> {
    return this.waitFor<string>(`const el = document.querySelector(${JSON.stringify(selector)}); return el ? (el.textContent || ' ') : null;`, selector, timeout);
  }

  async exists(selector: string): Promise<boolean> {
    return this.eval<boolean>(`return Boolean(document.querySelector(${JSON.stringify(selector)}));`);
  }

  async click(selector: string): Promise<void> {
    await this.waitFor(`const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled) return false; el.click(); return true;`, `click ${selector}`);
  }

  async fill(selector: string, value: string): Promise<void> {
    await this.waitFor(`const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true;`, `fill ${selector}`);
  }

  async go(path: string): Promise<void> {
    await this.eval(`location.hash = ${JSON.stringify(`#${path}`)}; return true;`);
    await this.waitFor(`return location.hash === ${JSON.stringify(`#${path}`)};`, `route ${path}`);
  }

  hash(): Promise<string> {
    return this.eval<string>('return location.hash;');
  }

  /** Switch the test kit server to a theme × use case, clear this app's data, and start again on the home screen. */
  async kit(useCase: string, theme = 'clinic', scheme: 'light' | 'dark' = 'light'): Promise<void> {
    const r = await fetch(`${SERVER_URL}/__kit`, { method: 'POST', body: JSON.stringify({ useCase, theme }) });
    expect(r.ok).toBe(true);
    await this.fire(`localStorage.clear(); localStorage.setItem('kit-scheme', ${JSON.stringify(scheme)}); location.hash = '#/'; location.reload();`);
    await sleep(500);
    await this.waitFor(`return document.querySelector('[data-testid="hero-title"]') && window.__kitCspViolations !== undefined && document.documentElement.dataset.scheme === ${JSON.stringify(scheme)} && document.querySelector('[data-testid="demo-ribbon"]') ? true : false;`, `home of ${theme} × ${useCase}`, 30_000);
  }

  /** A PNG of the window's web content, saved as <name>.png in SHOT. */
  async snapshot(name: string): Promise<string> {
    await sleep(400);
    const res = await fetch(`http://127.0.0.1:${CONTROL}/snapshot`, { method: 'POST' });
    if (!res.ok) throw new Error(`snapshot: ${await res.text()}`);
    mkdirSync(shots, { recursive: true });
    const file = join(shots, `${name}.png`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    return file;
  }

  /** What the Content Security Policy blocked since the page loaded. */
  cspViolations(): Promise<{ uri: string; directive: string }[]> {
    return this.eval('return window.__kitCspViolations || [];');
  }
}

async function up(url: string, timeout: number): Promise<boolean> {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return true;
    } catch { /* starting */ }
    await sleep(250);
  }
  return false;
}

export const test = base.extend<{ app: AppWindow }, { started: { app: AppWindow } }>({
  started: [async ({}, use) => {
    if (!existsSync(binary)) throw new Error(`No app at ${binary}: build it with \`npm run e2e:build\` (or set KIT_APP_BINARY).`);
    const children: ChildProcess[] = [];
    const server = spawn(process.execPath, [join(root, 'e2e', 'kit-server.mjs'), String(SERVER)], { stdio: 'inherit' });
    children.push(server);
    if (!(await up(`${SERVER_URL}/api/kit/health`, 10_000))) throw new Error('The test kit server did not start.');
    const app = spawn(binary, [], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, KIT_API_URL: SERVER_URL, KIT_E2E_PORT: String(CONTROL) } });
    children.push(app);
    try {
      if (!(await up(`http://127.0.0.1:${CONTROL}/health`, 60_000))) throw new Error('The app window did not open its control port.');
      const win = new AppWindow();
      await win.waitFor("return document.readyState === 'complete' && Boolean(document.querySelector('.shell'));", 'the app window', 30_000);
      await use({ app: win });
    } finally {
      for (const c of children.reverse()) c.kill();
    }
  }, { scope: 'worker' }],
  app: async ({ started }, use) => {
    await use(started.app);
  },
});

export { expect };
