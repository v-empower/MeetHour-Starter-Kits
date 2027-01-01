// The kit's data shapes, shared by the server (src/server) and the pages (src/app).
import type { Vars } from './fill';

export type Pair = [string, string];

export interface Theme {
  key: string;
  name: string;
  group: string | null;
  summary: string;
  tagline: string;
  icon: string;
  colors: { primary: string; primary_hover: string; dark: string; accent: string; on_primary: string };
  photo: string;
  defaultUseCase?: string | null;
  logo?: string | null;
  texts: {
    title: string; text1: string; text2: string; features_title: string; features_text: string;
    video_title: string; video_text: string; features: Pair[]; videofeatures: Pair[];
  };
  featureIcons: string[];
  videoFeatureIcons: string[];
}

export interface Copy {
  cta: string;
  steps: Pair[];
  book: Record<string, string>;
  waiting: Record<string, string | string[]> & { tips?: string[] };
  visit: Record<string, string>;
  host: Record<string, string>;
  // 1.1: payment step, shop panel, silent observer, plan badge.
  pay?: Record<string, string>;
  shop?: Record<string, string>;
  observer?: Record<string, string>;
  plan?: Record<string, string>;
  demo?: Record<string, string>;
}

/** A use case's payments: paid bookings (a price per booking) or products (live shopping, fundraising). */
export interface PaymentSpec { mode: 'booking' | 'products'; price?: number; currency?: string; label?: string }

/** A product as the catalog / kit.config.json lists it. */
export interface CatalogProduct { id: string; name: string; description?: string; price: number; currency: string; image?: string }

/** A product over the API. */
export interface Product { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }

/** GET /api/kit/config → payments (null when the use case takes no payments). */
export interface Payments { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null }

export type Flow = 'one_to_one' | 'queue' | 'group' | 'webinar';

export interface UseCase {
  key: string;
  name: string;
  shortName: string;
  summary: string;
  status: string;
  plan: string;
  flow: Flow;
  hostLabel: string;
  guestLabel: string;
  pages: string[];
  admit: boolean;
  copy: Copy;
  session: { noun: string; nounPlural: string; durationMin: number; capacity: number };
  conference: { toolbar: string[]; ui: Record<string, string>; config: Record<string, string | number | boolean>; meeting_options: string[] };
  payment?: PaymentSpec | null;
  products?: CatalogProduct[];
  observer?: boolean;
  whiteLabel?: boolean;
}

export interface ConfigOption { key: string; kind: 'bool' | 'int' | 'enum'; label: string; values?: string[]; min?: number; max?: number }

/** What every page needs to render (the server works it out per request; the browser gets it in the page). */
export interface KitContext {
  mode: 'live' | 'demo';
  appName: string;
  theme: Theme;
  useCase: UseCase;
  vars: Vars;
  timezone: string;
  /** The host code shown on the sign-in form in demo mode, else null. */
  hostCodeHint: string | null;
  /** Feather icon bodies (inner SVG) for the icons the theme names. */
  icons: Record<string, string>;
  payments: Payments | null;
  year: number;
}

/** The SDK join payload (contract/kit-api.md › Join). */
export interface Join {
  domain: string; meetingId: string; jwt: string; passcode: string; apiKey: string; displayName: string;
  role: 'host' | 'guest' | 'observer'; demo: boolean; expiresAt?: string; apiBase: string; scriptUrl?: string; joinUrl?: string;
  observerVisible?: boolean;
  conference?: { toolbar: string[]; config: Record<string, unknown>; featureFlags: Record<string, boolean> };
}
