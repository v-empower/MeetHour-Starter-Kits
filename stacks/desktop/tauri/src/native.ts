// The app's Rust core, as the front end calls it (src-tauri/src/lib.rs, the commands). Outside the app (the tests, or
// `npm run dev` in a browser) the same calls fall back to what a browser can do, so the screens run anywhere.
//
// Why there is a core at all: the kit's web backend sends no CORS headers, and the window's Content Security Policy
// lets the page reach Meet Hour only; so kit API calls and the theme photo go through the core, which talks to the one
// kit server it is set to (and nothing else). It also opens links in the system browser (Stripe Checkout, the web host
// dashboard), keeps the server address, and gives the camera and microphone to the meeting's own address only.
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { kitConfig } from './lib/kit';
import { resolveApiBase } from './lib/api';

export interface DesktopSettings {
  /** The kit server the app talks to now. */
  apiBase: string;
  /** The address set in Settings ('' = kit.config.json). */
  serverAddress: string;
  /** kit.config.json "apiUrl", else http://localhost:<apiPort>. */
  defaultApiBase: string;
  /** Meeting addresses the window's Content Security Policy allows (meethour.io and any the kit server named). */
  conferenceDomains: string[];
  appName: string;
}

export const inApp = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Requests through the Rust core: one fetch-like function for the kit API client (src/lib/api.ts). */
export function coreFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const signal = init.signal;
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', onAbort, { once: true });
    invoke<{ status: number; body: string }>('kit_request', {
      method: init.method ?? 'GET',
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? init.body : null,
    }).then(
      (r) => resolve(new Response([101, 204, 205, 304].includes(r.status) ? null : r.body, { status: r.status })),
      (e) => reject(new TypeError(String(e))),
    ).finally(() => signal?.removeEventListener('abort', onAbort));
  });
}

function browserSettings(): DesktopSettings {
  const saved = (() => {
    try { return localStorage.getItem('kit.serverAddress') ?? ''; } catch { return ''; }
  })();
  const defaultApiBase = resolveApiBase(kitConfig.apiUrl, 'desktop', kitConfig.apiPort);
  return {
    apiBase: saved ? resolveApiBase(saved, 'desktop', kitConfig.apiPort) : defaultApiBase,
    serverAddress: saved,
    defaultApiBase,
    conferenceDomains: ['meethour.io'],
    appName: kitConfig.appName ?? '',
  };
}

export const desktop = {
  /** The kit server address and what the window allows. */
  settings: (): Promise<DesktopSettings> => (inApp() ? invoke<DesktopSettings>('kit_settings') : Promise.resolve(browserSettings())),

  /** Set the kit server address ('' = back to kit.config.json); answers the new settings. */
  setServer: async (address: string): Promise<DesktopSettings> => {
    if (inApp()) return invoke<DesktopSettings>('kit_set_server', { address });
    try { localStorage.setItem('kit.serverAddress', address.trim()); } catch { /* private mode */ }
    return browserSettings();
  },

  /** fetch for the kit API client: through the core in the app, the browser's own elsewhere. */
  fetch: (url: string, init?: RequestInit): Promise<Response> => (inApp() ? coreFetch(url, init) : fetch(url, init)),

  /** An image of the kit server (the theme photo) as a data: URL; null when it cannot be loaded. */
  image: async (url: string): Promise<string | null> => {
    if (!inApp()) return url;
    try { return await invoke<string>('kit_image', { url }); } catch { return null; }
  },

  /** Open a page in the system browser (Stripe Checkout, the web host dashboard). */
  openExternal: async (url: string): Promise<void> => {
    if (inApp()) await invoke('open_external', { url });
    else window.open(url, '_blank', 'noopener');
  },

  /** The meeting's host while a meeting is open (camera and microphone for it only), null when it closes. */
  meetingMedia: async (host: string | null): Promise<void> => {
    if (inApp()) await invoke('meeting_media', { host });
  },

  /**
   * A meeting address the window does not allow yet (a white-label kit's own conference domain): the core adds it to
   * the Content Security Policy, which takes a restart; the app restarts and opens the same screen again.
   */
  allowConferenceDomain: async (domain: string): Promise<void> => {
    if (inApp()) await invoke('allow_conference_domain', { domain });
  },

  setTitle: async (title: string): Promise<void> => {
    document.title = title;
    if (inApp()) await getCurrentWindow().setTitle(title).catch(() => undefined);
  },

  /** The window came back to the front (after Stripe Checkout in the browser, for example). Returns stop(). */
  onFocus: (cb: () => void): (() => void) => {
    const onVisible = () => { if (document.visibilityState === 'visible') cb(); };
    window.addEventListener('focus', cb);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', cb);
      document.removeEventListener('visibilitychange', onVisible);
    };
  },
};

export type Desktop = typeof desktop;
