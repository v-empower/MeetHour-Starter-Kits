// The window: boots the kit (packaged copy first, then the kit server's GET /api/kit/config), draws the frame (header
// with the brand and links, footer with the credit line: none for white-label kits), and shows one screen at a time
// by the address after # (the web kit's paths: #/, #/book, #/waiting/<id>, #/pay/<id>, #/visit/<id>, #/host ...).
import { themeCss } from '../shared/theme.js';
import { homeModel } from '../shared/screens.js';
import { desktop } from './bridge.js';
import { boot, kitKey, refreshServer, setScheme, state, subscribe } from './state.js';
import { h, icon, mount } from './dom.js';
import { homeScreen } from './screens/home.js';
import { bookScreen } from './screens/book.js';
import { waitingScreen } from './screens/waiting.js';
import { payScreen } from './screens/pay.js';
import { hostSessionScreen, visitScreen } from './screens/meeting.js';
import { endedScreen } from './screens/ended.js';
import { hostScreen } from './screens/host.js';
import { settingsScreen } from './screens/settings.js';

const ROUTES = [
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

/** "#/waiting/b_1?x=1" → { screen, params: { id: 'b_1' }, query: { x: '1' }, path: '/waiting/b_1' }. */
export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#/, '') || '/';
  const [path, search = ''] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  for (const [pattern, screen] of ROUTES) {
    const names = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
    const m = path.match(re);
    if (m) return { screen, pattern, path, query, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])) };
  }
  return { screen: homeScreen, pattern: '/', path: '/', query, params: {} };
}

const root = document.getElementById('app');
const header = h('header', { class: 'header' });
const main = h('main', { id: 'main', tabindex: '-1' });
const footer = h('footer', { class: 'footer' });
const shell = h('div', { class: 'shell' }, header, main, footer);

let current = null; // { route, dispose, key, meeting }

export function go(path, { replace = false } = {}) {
  const hash = `#${path}`;
  if (replace) {
    history.replaceState(null, '', hash);
    render();
  } else if (location.hash === hash) render();
  else location.hash = hash;
}

function effectiveScheme() {
  if (state.scheme === 'light' || state.scheme === 'dark') return state.scheme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function drawFrame() {
  const kit = state.kit;
  if (!kit) return;
  document.getElementById('theme-css').textContent = themeCss(kit.theme);
  if (state.scheme === 'light' || state.scheme === 'dark') document.documentElement.dataset.scheme = state.scheme;
  else delete document.documentElement.dataset.scheme;
  document.title = kit.appName;
  desktop.setTitle(kit.appName);
  const m = homeModel(kit, state.payments);
  const dark = effectiveScheme() === 'dark';
  const toggleLabel = dark ? 'Use light mode' : 'Use dark mode';
  const link = (label, path, testId) => h('a', { href: `#${path}`, 'data-testid': testId, 'aria-current': current?.route.path === path ? 'page' : null }, label);
  mount(header, h('div', { class: 'wrap' },
    h('button', { type: 'button', class: 'skip', onclick: () => main.focus() }, 'Skip to content'),
    h('a', { href: '#/', class: 'brand', 'aria-label': `${kit.appName}, home` },
      h('span', { class: 'brand-mark' }, kit.theme.logo && /^https?:\/\//.test(kit.theme.logo) ? h('img', { src: kit.theme.logo, alt: '' }) : icon(kit.theme.icon || 'video', 20)),
      h('span', { class: 'brand-name', 'data-testid': 'app-name' }, kit.appName)),
    h('nav', { class: 'nav', 'aria-label': 'Main' },
      m.nav.book ? link(m.nav.book, '/book', 'nav-book') : null,
      link(m.nav.host, '/host', 'nav-host'),
      h('a', { href: '#/settings', class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', 'data-testid': 'nav-settings' }, icon('settings', 18)),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': toggleLabel, title: toggleLabel, 'data-testid': 'scheme-toggle',
        onclick: () => setScheme(dark ? 'light' : 'dark'),
      }, icon(dark ? 'sun' : 'moon', 18)))));
  mount(footer, h('div', { class: 'wrap' },
    h('span', null, `© ${new Date().getFullYear()} ${kit.appName}${state.mode === 'demo' ? ' · Demo mode' : ''}`),
    // White-label kits name no video provider (homeModel().credit).
    h('span', { 'data-testid': 'credit' }, m.credit)));
}

function render() {
  if (!state.kit) {
    mount(root, h('div', { class: 'page' }, h('div', { class: 'wrap' }, h('div', { class: 'card problem', role: 'alert' },
      h('h2', null, 'This app has no kit inside'), h('p', null, state.bundled.problem ?? 'kit/catalog.json is missing.')))));
    return;
  }
  const route = parseRoute(location.hash);
  current?.dispose?.();
  let alive = true;
  const cleanups = [];
  const ctx = {
    params: route.params,
    query: route.query,
    go: (path) => go(path),
    replace: (path) => go(path, { replace: true }),
    alive: () => alive,
    onDispose: (fn) => cleanups.push(fn),
    /** Run now and every `ms` while the screen is shown and the window is not hidden; a slow answer never overlaps. Returns stop(). */
    poll(fn, ms) {
      let running = false;
      const tick = async () => {
        if (!alive || running || document.visibilityState === 'hidden') return;
        running = true;
        try { await fn(); } finally { running = false; }
      };
      tick();
      const timer = setInterval(tick, ms);
      const stop = () => clearInterval(timer);
      cleanups.push(stop);
      return stop;
    },
    /** The window came back to the front (after Stripe Checkout in the browser, for example). */
    onFocus(fn) {
      cleanups.push(desktop.onFocus(() => alive && fn()));
    },
    /** Meeting screens use the whole window (no header and footer). */
    meeting(on) {
      shell.classList.toggle('in-meeting', Boolean(on));
      if (current) current.meeting = Boolean(on);
    },
  };
  shell.classList.remove('in-meeting');
  const view = h('div', { class: 'screen', 'data-screen': route.pattern });
  mount(main, view);
  current = {
    route, key: kitKey(), meeting: false,
    dispose: () => {
      alive = false;
      for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* already gone */ } }
    },
  };
  drawFrame();
  route.screen(view, ctx);
  if (!root.contains(shell)) mount(root, shell);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', render);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawFrame);

subscribe(() => {
  if (!current) return;
  // A different theme, use case, mode or payments: draw the screen again (never in the middle of a meeting).
  if (current.key !== kitKey() && !current.meeting) render();
  else drawFrame();
});

(async () => {
  await boot();
  render();
  await refreshServer();
  // Back in the app: ask again (the server may have started, or its .env theme may have changed).
  desktop.onFocus(() => refreshServer());
})();
