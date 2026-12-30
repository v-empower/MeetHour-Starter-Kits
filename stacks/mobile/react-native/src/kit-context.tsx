// App-wide state: the kit (theme, use case, name), the colour scheme and its tokens, the kit API client, what the kit
// server said about itself (/api/kit/config) and the host's sign-in.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// bundled in the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform, useColorScheme } from 'react-native';
import { createClient, isHostAuth, KitApiError, resolveApiBase, type KitClient, type Mode, type Payments } from './api';
import { bundledKit, kitConfig, kitFromServer, makeFill, type Kit } from './kit';
import { resolvePayments, type KitPayments } from './features';
import { tokens, type Scheme, type Tokens } from './theme';
import type { Vars } from './fill';
import * as storage from './storage';

export type ServerState = 'loading' | 'ok' | 'unreachable' | 'error';

export interface KitContextValue extends Kit {
  apiBase: string;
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
  t: Tokens;
  f: (text: string | undefined, extra?: Vars) => string;
  /** The signed-in host code; undefined while it is read from the keychain, null when signed out. */
  hostCode: string | null | undefined;
  signIn: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const KitContext = createContext<KitContextValue | null>(null);

export function apiBaseFromConfig(): string {
  // kit.config.json "apiUrl" (your computer's address for a phone), else the simulator / emulator host on "apiPort".
  return resolveApiBase(kitConfig.apiUrl, Platform.OS, kitConfig.apiPort);
}

export function KitProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const scheme: Scheme = system === 'dark' ? 'dark' : 'light';
  const apiBase = useMemo(apiBaseFromConfig, []);
  const api = useMemo(() => createClient({ baseUrl: apiBase }), [apiBase]);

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
    refreshServer();
    // Do not keep the first screen waiting for a server that is down: after a moment, show the bundled kit.
    const timer = setTimeout(() => setBooted(true), 1500);
    // Back in the app: ask again (the server may have started, or its .env theme may have changed).
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshServer();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [refreshServer]);

  useEffect(() => {
    storage.getHostCode().then((code) => setHostCodeState(code));
  }, []);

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

  const themeTokens = useMemo(() => tokens(kit.theme), [kit.theme]);
  const payments = useMemo(() => resolvePayments(kit.useCase, serverPayments), [kit.useCase, serverPayments]);
  const value = useMemo<KitContextValue>(() => ({
    ...kit,
    apiBase,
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
    t: themeTokens[scheme],
    f: makeFill(kit.useCase),
    hostCode,
    signIn,
    signOut,
  }), [kit, apiBase, api, booted, source, mode, hostCodeHint, payments, server, serverError, refreshServer, scheme, themeTokens, hostCode, signIn, signOut]);

  return <KitContext.Provider value={value}>{children}</KitContext.Provider>;
}

export function useKit(): KitContextValue {
  const value = useContext(KitContext);
  if (!value) throw new Error('useKit() needs <KitProvider> (src/app/_layout.tsx).');
  return value;
}

/** True when an error means the stored host code no longer works (changed HOST_ACCESS_CODE). */
export const needsSignIn = isHostAuth;
