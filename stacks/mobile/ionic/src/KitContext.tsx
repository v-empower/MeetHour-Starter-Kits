// App-wide state: the kit (theme, use case, name), the colour scheme and its tokens, the kit API client, what the kit
// server said about itself (/api/kit/config) and the host's sign-in.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// bundled in the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient, KitApiError, resolveApiBase, type KitClient, type Mode, type Payments } from './lib/api';
import { bundledKit, kitConfig, kitFromServer, makeFill, type Kit } from './lib/kit';
import { resolvePayments, type KitPayments } from './lib/features';
import { cssVars, tokens, type Scheme, type Tokens } from './lib/theme';
import type { Vars } from './lib/fill';
import { platformFetch } from './lib/http';
import { onAppState, platform, statusBarFor } from './lib/native';
import * as storage from './lib/storage';

export type ServerState = 'loading' | 'ok' | 'unreachable' | 'error';

export interface KitContextValue extends Kit {
  apiBase: string;
  /** The address from kit.config.json / the simulator or emulator default, before any Settings choice. */
  defaultApiBase: string;
  /** The address chosen in Settings, '' when none. */
  apiUrlSetting: string;
  setApiUrl: (url: string) => Promise<void>;
  api: KitClient;
  /** True once the kit server answered (or did not, within a moment): screens show the server's theme from then on. */
  booted: boolean;
  /** Where the theme and texts come from right now: the kit server, or the copy bundled in the app. */
  source: 'server' | 'bundled';
  /** What the kit server said: demo or live mode, the demo host code, the conference domain. */
  mode: Mode | null;
  hostCodeHint: string | null;
  /** How this kit takes payments (paid bookings or a shop), null when it takes none; provider null until the server says. */
  payments: KitPayments | null;
  server: ServerState;
  serverError: KitApiError | null;
  refreshServer: () => Promise<void>;
  scheme: Scheme;
  schemeChoice: storage.SchemeChoice;
  setSchemeChoice: (choice: storage.SchemeChoice) => Promise<void>;
  t: Tokens;
  f: (text: string | undefined, extra?: Vars) => string;
  /** The signed-in host code; undefined while it is read from storage, null when signed out. */
  hostCode: string | null | undefined;
  signIn: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const KitContext = createContext<KitContextValue | null>(null);

/** kit.config.json "apiUrl" (your computer's address for a phone), else the simulator / emulator host on "apiPort". */
export function apiBaseFromConfig(): string {
  return resolveApiBase(kitConfig.apiUrl, platform(), kitConfig.apiPort);
}

function useSystemScheme(): Scheme {
  const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const [dark, setDark] = useState(Boolean(query?.matches));
  useEffect(() => {
    if (!query) return undefined;
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, [query]);
  return dark ? 'dark' : 'light';
}

/** Put the theme's CSS variables on the page (Ionic's and the kit's own), and Ionic's dark palette class in dark mode. */
export function applyTheme(t: Tokens, scheme: Scheme, el: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(cssVars(t))) el.style.setProperty(name, value);
  el.classList.toggle('ion-palette-dark', scheme === 'dark');
  el.style.colorScheme = scheme;
}

export function KitProvider({ children }: { children: ReactNode }) {
  const system = useSystemScheme();
  const [schemeChoice, setChoice] = useState<storage.SchemeChoice>('system');
  const scheme: Scheme = schemeChoice === 'system' ? system : schemeChoice;
  const defaultApiBase = useMemo(apiBaseFromConfig, []);
  const [apiUrlSetting, setApiUrlSetting] = useState('');
  const [settingsRead, setSettingsRead] = useState(false);
  const apiBase = useMemo(() => (apiUrlSetting ? resolveApiBase(apiUrlSetting, platform(), kitConfig.apiPort) : defaultApiBase), [apiUrlSetting, defaultApiBase]);
  const api = useMemo(() => createClient({ baseUrl: apiBase, fetch: platformFetch }), [apiBase]);

  const [kit, setKit] = useState<Kit>(bundledKit);
  const [source, setSource] = useState<'server' | 'bundled'>('bundled');
  const [booted, setBooted] = useState(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [hostCodeHint, setHint] = useState<string | null>(null);
  // undefined: not said (server not reached yet, or a 1.0 server); null: no payments.
  const [serverPayments, setServerPayments] = useState<Payments | null | undefined>(undefined);
  const [server, setServer] = useState<ServerState>('loading');
  const [serverError, setServerError] = useState<KitApiError | null>(null);
  const [hostCode, setHostCodeState] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    Promise.all([storage.getApiUrl(), storage.getScheme(), storage.getHostCode()]).then(([url, choice, code]) => {
      setApiUrlSetting(url);
      setChoice(choice);
      setHostCodeState(code);
      setSettingsRead(true);
    });
  }, []);

  const refreshServer = useCallback(async () => {
    try {
      const config = await api.config();
      const fromServer = kitFromServer(config);
      if (fromServer) {
        setKit(fromServer);
        setSource('server');
      }
      setMode(config.mode === 'live' ? 'live' : 'demo');
      setHint(config.hostCodeHint ?? null);
      setServerPayments(config.payments);
      setServer('ok');
      setServerError(null);
    } catch (e) {
      const err = e instanceof KitApiError ? e : new KitApiError(String(e), 'network', 0, `${apiBase}/api/kit/config`);
      setServer(err.code === 'network' || err.code === 'timeout' ? 'unreachable' : 'error');
      setServerError(err);
    } finally {
      setBooted(true);
    }
  }, [api, apiBase]);

  useEffect(() => {
    if (!settingsRead) return undefined;
    refreshServer();
    // Do not keep the first screen waiting for a server that is down: after a moment, show the bundled kit.
    const timer = setTimeout(() => setBooted(true), 1500);
    // Back in the app: ask again (the server may have started, or its .env theme may have changed).
    const stop = onAppState(() => refreshServer());
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [refreshServer, settingsRead]);

  const signIn = useCallback(async (code: string) => {
    const clean = code.trim();
    await api.host.login(clean); // 401 host_auth when wrong
    await storage.setHostCode(clean);
    setHostCodeState(clean);
  }, [api]);

  const signOut = useCallback(async () => {
    await storage.clearHostCode();
    setHostCodeState(null);
  }, []);

  const setApiUrl = useCallback(async (url: string) => {
    await storage.setApiUrl(url);
    setServer('loading');
    setApiUrlSetting(url.trim());
  }, []);

  const setSchemeChoice = useCallback(async (choice: storage.SchemeChoice) => {
    await storage.setScheme(choice);
    setChoice(choice);
  }, []);

  const themeTokens = useMemo(() => tokens(kit.theme), [kit.theme]);
  const t = themeTokens[scheme];
  useEffect(() => {
    applyTheme(t, scheme);
    statusBarFor(scheme, t.bg);
  }, [t, scheme]);

  const payments = useMemo(() => resolvePayments(kit.useCase, serverPayments), [kit.useCase, serverPayments]);
  const value = useMemo<KitContextValue>(() => ({
    ...kit,
    apiBase,
    defaultApiBase,
    apiUrlSetting,
    setApiUrl,
    api,
    booted,
    source,
    mode,
    hostCodeHint,
    payments,
    server,
    serverError,
    refreshServer,
    scheme,
    schemeChoice,
    setSchemeChoice,
    t,
    f: makeFill(kit.useCase),
    hostCode,
    signIn,
    signOut,
  }), [kit, apiBase, defaultApiBase, apiUrlSetting, setApiUrl, api, booted, source, mode, hostCodeHint, payments, server, serverError,
    refreshServer, scheme, schemeChoice, setSchemeChoice, t, hostCode, signIn, signOut]);

  return <KitContext.Provider value={value}>{children}</KitContext.Provider>;
}

export function useKit(): KitContextValue {
  const value = useContext(KitContext);
  if (!value) throw new Error('useKit() needs <KitProvider> (src/App.tsx).');
  return value;
}
