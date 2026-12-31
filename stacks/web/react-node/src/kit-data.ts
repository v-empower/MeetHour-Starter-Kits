// The page data the server puts in every page (#kit-data, see server/html.ts): app name, mode, theme, use case and its
// texts. The same data renders the page on the server and in the browser, so the first paint already has the texts.
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import type { Theme, UseCase } from '../server/lib/kit';
import { fillWith, type Vars } from './lib/fill';

export interface Payments { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null }

export interface KitData {
  appName: string;
  mode: 'live' | 'demo';
  year: number;
  timezone: string;
  /** The host code in demo mode ("demo"), else null. */
  hostHint: string | null;
  theme: Theme;
  useCase: UseCase;
  vars: Vars;
  payments: Payments | null;
}

export const KitContext = createContext<KitData | null>(null);

export function useKit(): KitData {
  const data = useContext(KitContext);
  if (!data) throw new Error('The kit data is missing (#kit-data).');
  return data;
}

/** Fill {noun}, {host}, {guest} ... in a text, with extra words. */
export function useFill(): (text: string | undefined, extra?: Vars) => string {
  const { vars } = useKit();
  return (text, extra = {}) => fillWith(text, { ...vars, ...extra });
}

/** "<page> · <app name>" in the browser tab (the server writes the same title into the page). */
export function usePageTitle(page: string | null): void {
  const { appName } = useKit();
  useEffect(() => {
    document.title = page ? `${page} · ${appName}` : appName;
  }, [page, appName]);
}

const noop = () => () => {};
/** False while the server's HTML is being hydrated, true after: for what only the browser knows (its time zone, its locale). */
export function useHydrated(): boolean {
  return useSyncExternalStore(noop, () => true, () => false);
}

/** Read #kit-data in the browser. */
export function readKitData(): KitData {
  return JSON.parse(document.getElementById('kit-data')?.textContent ?? 'null') as KitData;
}

/** The :id of the page's address when it looks like a kit id (the server answers other ids with the 404 page). */
export function validId(id: string | undefined): string | null {
  return id && /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
}
