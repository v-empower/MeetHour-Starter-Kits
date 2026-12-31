// App-wide state: the kit (theme, use case, name), what the kit server said about itself (GET /api/kit/config), the
// server address and the light / dark choice. The kit server is the source of truth for the theme, the use case and the
// app name (its .env: KIT_THEME, KIT_USE_CASE, KIT_BRAND_*); the copy packaged in the app (kit.config.json +
// kit/catalog.json) is only the fallback while the server cannot be reached.
import { KitApiError } from '../shared/api.js';
import { kitFromServer, makeFill, resolveKit } from '../shared/kit.js';
import { resolvePayments } from '../shared/features.js';
import { api, desktop } from './bridge.js';

export const state = {
  /** @type {import('../shared/kit.js').Kit | null} */
  kit: null,
  /** Where the theme and texts come from right now: the kit server, or the copy packaged in the app. */
  source: 'bundled',
  /** @type {'demo' | 'live' | null} */
  mode: null,
  hostCodeHint: null,
  /** undefined: not said yet (server not reached, or a 1.0 server); null: no payments. */
  serverPayments: undefined,
  payments: null,
  /** @type {'loading' | 'ok' | 'unreachable' | 'error'} */
  server: 'loading',
  /** @type {KitApiError | null} */
  serverError: null,
  settings: { serverAddress: '', apiBase: '', defaultApiBase: '' },
  /** @type {'system' | 'light' | 'dark'} */
  scheme: 'system',
  bundled: { config: {}, catalog: null, problem: null, appName: '' },
  f: (t) => String(t ?? ''),
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A short key for what the screens depend on (the kit, the mode, whether the server answers): when it changes, the screen is drawn again. */
export const kitKey = () => JSON.stringify([state.kit?.theme.key, state.kit?.theme.colors, state.kit?.theme.photoUrl, state.kit?.useCase.key, state.kit?.appName, state.mode, state.payments, state.source, state.server, state.hostCodeHint]);

function notify() {
  if (state.kit) {
    state.payments = resolvePayments(state.kit.useCase, state.serverPayments);
    state.f = makeFill(state.kit.useCase);
  }
  for (const fn of listeners) fn();
}

export async function boot() {
  const b = await desktop.boot();
  state.bundled = { config: b.config ?? {}, catalog: b.catalog, problem: b.problem, appName: b.appName };
  state.settings = b.settings;
  state.scheme = b.scheme;
  if (b.catalog) state.kit = resolveKit(b.catalog, b.config ?? {});
  notify();
}

let refreshing = null;
/** Ask the kit server for its theme, use case, mode and payments (at start, and each time the window comes back). */
export function refreshServer() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const config = await api.config();
      const fromServer = kitFromServer(config);
      if (fromServer) {
        state.kit = fromServer;
        state.source = 'server';
      }
      state.mode = config.mode === 'live' ? 'live' : 'demo';
      state.hostCodeHint = config.hostCodeHint ?? null;
      state.serverPayments = config.payments;
      state.server = 'ok';
      state.serverError = null;
    } catch (e) {
      const err = e instanceof KitApiError ? e : new KitApiError(String(e), 'network', 0, `${state.settings.apiBase}/api/kit/config`);
      state.server = err.code === 'network' || err.code === 'timeout' ? 'unreachable' : 'error';
      state.serverError = err;
    } finally {
      refreshing = null;
      notify();
    }
  })();
  return refreshing;
}

export async function reloadSettings() {
  state.settings = await api.settings.get();
  notify();
}

/** 'system' → follow macOS; 'light' / 'dark' → the switch's choice (kept by the main process). */
export async function setScheme(scheme) {
  state.scheme = await desktop.setScheme(scheme);
  notify();
}

export { notify };
