// The window: boots the kit (the built-in copy first, then the kit server's GET /api/kit/config), draws the frame
// (header with the brand and links, footer with the credit line: none for white-label kits), paints the theme (the web
// kit's CSS variables, light or dark) and shows one screen at a time by the address after # (the web kit's paths: #/,
// #/book, #/waiting/<id>, #/pay/<id>, #/visit/<id>, #/host, #/host/session/<id>, #/ended, #/settings).
import { hasBooking } from './lib/kit';
import { bookModel, homeModel } from './lib/screens';
import { themeVars } from './lib/theme';
import { desktop, kitKey, loadSettings, refreshServer, setSchemeChoice, state, subscribe } from './state';
import { h, icon, mount } from './ui/dom';
import type { Screen, ScreenContext } from './ui/context';
import { homeScreen } from './screens/home';
import { bookScreen } from './screens/book';
import { waitingScreen } from './screens/waiting';
import { payScreen } from './screens/pay';
import { hostSessionScreen, visitScreen } from './screens/meeting';
import { endedScreen } from './screens/ended';
import { hostScreen } from './screens/host';
import { settingsScreen } from './screens/settings';

const ROUTES: [string, Screen][] = [
  ['/', homeScreen],
  ['/book', bookScreen],
  ['/waiting/:id', waitingScreen],
  ['/pay/:id', payScreen],
  ['/visit/:id', visitScreen],
  ['/ended', endedScreen],
  ['/host', hostScreen],
  ['/host/session/:id', hostSessionScreen],
  ['/settings', settingsScreen],
];

export interface Route { screen: Screen; pattern: string; path: string; query: Record<string, string>; params: Record<string, string> }

/** "#/waiting/b_1?x=1" → { screen, params: { id: 'b_1' }, query: { x: '1' }, path: '/waiting/b_1' }. */
export function parseRoute(hash: string): Route {
  const raw = String(hash || '').replace(/^#/, '') || '/';
  const [path, search = ''] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  for (const [pattern, screen] of ROUTES) {
    const names: string[] = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n: string) => { names.push(n); return '([^/]+)'; })}$`);
    const m = path.match(re);
    if (m) return { screen, pattern, path, query, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])) };
  }
  return { screen: homeScreen, pattern: '/', path: '/', query, params: {} };
}

/** The light / dark scheme in effect: the switch's choice, else the system setting. */
export function effectiveScheme(): 'light' | 'dark' {
  if (state.scheme === 'light' || state.scheme === 'dark') return state.scheme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Paint the theme: the web kit's CSS variables on <html> (CSSOM, so the strict CSP needs no inline styles). */
export function paintTheme(): void {
  const scheme = effectiveScheme();
  const root = document.documentElement;
  for (const [name, value] of Object.entries(themeVars(state.kit.theme, scheme))) root.style.setProperty(name, value);
  root.style.setProperty('color-scheme', scheme);
  root.dataset.scheme = scheme;
}

interface Current { route: Route; hash: string; key: string; meeting: boolean; dispose: () => void }

export function startApp(root: HTMLElement): { render: () => void; go: (path: string, opts?: { replace?: boolean }) => void } {
  const header = h('header', { class: 'header' });
  const main = h('main', { id: 'main', tabindex: '-1' });
  const footer = h('footer', { class: 'footer' });
  const shell = h('div', { class: 'shell' }, header, main, footer);
  let current: Current | null = null;

  function go(path: string, { replace = false } = {}): void {
    const hash = `#${path}`;
    if (replace) {
      history.replaceState(null, '', hash);
      render();
    } else if (location.hash === hash) render();
    else location.hash = hash;
  }

  function drawFrame(): void {
    const kit = state.kit;
    const u = kit.useCase;
    paintTheme();
    void desktop.setTitle(kit.appName);
    const m = homeModel(kit, state.payments);
    const dark = effectiveScheme() === 'dark';
    const toggleLabel = dark ? 'Use light mode' : 'Use dark mode';
    const link = (label: string, path: string, testId: string) =>
      h('a', { href: `#${path}`, 'data-testid': testId, 'aria-current': current?.route.path === path ? 'page' : null }, label);
    mount(header, h('div', { class: 'wrap' },
      h('button', { type: 'button', class: 'skip', onclick: () => main.focus() }, 'Skip to content'),
      h('a', { href: '#/', class: 'brand', 'aria-label': `${kit.appName}, home` },
        h('span', { class: 'brand-mark' }, icon(kit.theme.icon || 'video', 20)),
        h('span', { class: 'brand-name', 'data-testid': 'app-name' }, kit.appName)),
      h('nav', { class: 'nav', 'aria-label': 'Main' },
        hasBooking(u) ? link(bookModel(u).title, '/book', 'nav-book') : null,
        link(u.hostLabel, '/host', 'nav-host'),
        h('a', { href: '#/settings', class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', 'data-testid': 'nav-settings' }, icon('settings', 18)),
        h('button', {
          type: 'button', class: 'icon-btn', 'aria-label': toggleLabel, title: toggleLabel, 'data-testid': 'scheme-toggle',
          onclick: () => setSchemeChoice(dark ? 'light' : 'dark'),
        }, icon(dark ? 'sun' : 'moon', 18)))));
    mount(footer, h('div', { class: 'wrap' },
      h('span', null, `© ${new Date().getFullYear()} ${kit.appName}${state.mode === 'demo' ? ' · Demo mode' : ''}`),
      // White-label kits name no video provider (homeModel().credit).
      h('span', { 'data-testid': 'credit' }, m.credit)));
  }

  function render(): void {
    const route = parseRoute(location.hash);
    current?.dispose();
    let alive = true;
    const cleanups: (() => void)[] = [];
    const ctx: ScreenContext = {
      params: route.params,
      query: route.query,
      go: (path) => go(path),
      replace: (path) => go(path, { replace: true }),
      alive: () => alive,
      onDispose: (fn) => { cleanups.push(fn); },
      poll(fn, ms) {
        let running = false;
        // A desktop window keeps checking while it is behind other windows (macOS reports an occluded window as
        // hidden): the waiting room still opens the meeting when the host lets the guest in.
        const tick = async () => {
          if (!alive || running) return;
          running = true;
          try { await fn(); } finally { running = false; }
        };
        void tick();
        const timer = setInterval(tick, ms);
        const stop = () => clearInterval(timer);
        cleanups.push(stop);
        return stop;
      },
      onFocus(fn) {
        cleanups.push(desktop.onFocus(() => { if (alive) fn(); }));
      },
      meeting(on) {
        shell.classList.toggle('in-meeting', on);
        if (current) current.meeting = on;
      },
    };
    shell.classList.remove('in-meeting');
    const view = h('div', { class: 'screen', 'data-screen': route.pattern });
    mount(main, view);
    current = {
      route, hash: location.hash, key: kitKey(), meeting: false,
      dispose: () => {
        alive = false;
        for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* already gone */ } }
      },
    };
    drawFrame();
    route.screen(view, ctx);
    if (!root.contains(shell)) mount(root, shell);
    window.scrollTo?.(0, 0);
  }

  // A screen already drawn for this address is not drawn again (a replace() draws it at once).
  window.addEventListener('hashchange', () => { if (!current || current.hash !== location.hash) render(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (current) drawFrame(); });
  subscribe(() => {
    if (!current) return;
    // A different theme, use case, mode or payments: draw the screen again (never in the middle of a meeting).
    if (current.key !== kitKey() && !current.meeting) render();
    else drawFrame();
  });
  return { render, go };
}

/** Start the app in the window: settings from the core, the first screen, then the kit server's own theme. */
export async function boot(root: HTMLElement): Promise<void> {
  const app = startApp(root);
  try {
    await loadSettings();
  } catch {
    /* outside the app the defaults stay */
  }
  app.render();
  await refreshServer();
  // Back in the app: ask again (the server may have started, or its .env theme may have changed).
  desktop.onFocus(() => { void refreshServer(); });
}
