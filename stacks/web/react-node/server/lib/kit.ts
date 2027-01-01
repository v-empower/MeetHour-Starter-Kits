// Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
// read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts).
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fillWith, type Vars } from '../../src/lib/fill';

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
  pay?: Record<string, string>;
  shop?: Record<string, string>;
  observer?: Record<string, string>;
  plan?: Record<string, string>;
  demo?: Record<string, string>;
}

/** A product a use case sells (live shopping) or a gift amount (fundraising); amounts in minor units (cents). */
export interface Product { id: string; name: string; description?: string; price: number; currency: string; image?: string }
export interface Payment { mode: 'booking' | 'products'; price?: number; currency?: string; label?: string }

export interface UseCase {
  key: string;
  name: string;
  shortName: string;
  summary: string;
  status: string;
  plan: string;
  flow: 'one_to_one' | 'queue' | 'group' | 'webinar';
  hostLabel: string;
  guestLabel: string;
  pages: string[];
  admit: boolean;
  copy: Copy;
  session: { noun: string; nounPlural: string; durationMin: number; capacity: number };
  conference: { toolbar: string[]; ui: Record<string, string>; config: Record<string, string | number | boolean>; meeting_options: string[] };
  // Use case features (contract/kit-api.md "Use case features").
  payment?: Payment | null;
  products?: Product[];
  observer?: boolean;
  whiteLabel?: boolean;
}

export interface ConfigOption { key: string; kind: 'bool' | 'int' | 'enum'; label: string; values?: string[]; min?: number; max?: number }

interface Catalog {
  version: string; themes: Theme[]; useCases: Record<string, UseCase>;
  conference: { toolbar: { value: string; label: string }[]; configOptions: ConfigOption[] };
}
type Settings = Record<string, any>;
export interface KitConfig {
  theme?: string; useCase?: string; appName?: string; brand?: Partial<Theme> & { name?: string };
  /** Replaces the use case's product list (live shopping, fundraising). */
  products?: Product[];
  // Conference UI Settings (ui) / Config Settings (config) for every join; account = the customer's saved settings.
  conference?: { ui?: Settings; config?: Settings; account?: { ui?: Settings; config?: Settings }; themeColors?: boolean };
}

let cache: { key: string; catalog: Catalog; config: KitConfig } | null = null;

function load() {
  // Read once; tests (which switch folders and kit.config.json) read again when the files change.
  const root = process.cwd();
  const key = process.env.NODE_ENV === 'test'
    ? `${root}:${statSync(join(root, 'kit/catalog.json')).mtimeMs}:${statSync(join(root, 'kit.config.json')).mtimeMs}` : 'once';
  if (!cache || cache.key !== key) {
    cache = {
      key,
      catalog: JSON.parse(readFileSync(join(root, 'kit/catalog.json'), 'utf8')),
      config: JSON.parse(readFileSync(join(root, 'kit.config.json'), 'utf8')),
    };
  }
  return cache;
}

export function catalog(): Catalog {
  return load().catalog;
}

export function kitConfig(): KitConfig {
  return load().config;
}

/** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
export function theme(): Theme {
  const { catalog: c, config } = load();
  const key = process.env.KIT_THEME || config.theme || 'clinic';
  if (key === 'my-brand') {
    // "My brand": .env (KIT_BRAND_*, written by the Studio download) over kit.config.json brand over the corporate theme.
    const base = c.themes.find((t) => t.key === 'corporate') ?? c.themes[0];
    const brand = config.brand ?? {};
    const hex = (v?: string) => (v && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : undefined);
    const primary = hex(process.env.KIT_BRAND_PRIMARY) ?? brand.colors?.primary ?? base.colors.primary;
    const accent = hex(process.env.KIT_BRAND_ACCENT) ?? brand.colors?.accent ?? base.colors.accent;
    const envColors = hex(process.env.KIT_BRAND_PRIMARY)
      ? { primary, primary_hover: primary, dark: mixDark(primary), accent, on_primary: '#ffffff' } : undefined;
    const logo = (process.env.KIT_BRAND_LOGO_URL || '').startsWith('https://') ? process.env.KIT_BRAND_LOGO_URL : brand.logo ?? null;
    return {
      ...base, ...brand, key: 'my-brand', name: process.env.KIT_BRAND_NAME || brand.name || base.name,
      colors: envColors ?? { ...base.colors, ...(brand.colors ?? {}), accent }, logo,
      texts: { ...base.texts, ...stripEmpty(brand.texts ?? {}) },
    } as Theme;
  }
  return c.themes.find((t) => t.key === key) ?? c.themes.find((t) => t.key === 'clinic')!;
}

export function useCase(): UseCase {
  const { catalog: c, config } = load();
  const key = process.env.KIT_USE_CASE || config.useCase || theme().defaultUseCase || 'telehealth';
  return c.useCases[key] ?? c.useCases.telehealth;
}

export function appName(): string {
  const { config } = load();
  const mine = (process.env.KIT_THEME || config.theme) === 'my-brand';
  return process.env.KIT_APP_NAME || config.appName || (mine ? process.env.KIT_BRAND_NAME || config.brand?.name : '') || theme().name;
}

/** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
function mixDark(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.45));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function stripEmpty<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null))) as Partial<T>;
}

/** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export function vars(): Vars {
  const u = useCase();
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

/** Fill {noun}, {host}, {guest} ... in a text. */
export function fill(text: string | undefined, extra: Vars = {}): string {
  return fillWith(text, { ...vars(), ...extra });
}

export const env = {
  get clientId() { return process.env.MEETHOUR_CLIENT_ID ?? ''; },
  get clientSecret() { return process.env.MEETHOUR_CLIENT_SECRET ?? ''; },
  get username() { return process.env.MEETHOUR_USERNAME ?? ''; },
  get password() { return process.env.MEETHOUR_PASSWORD ?? ''; },
  get apiKey() { return process.env.MEETHOUR_API_KEY ?? ''; },
  get webhookSecret() { return process.env.MEETHOUR_WEBHOOK_SECRET || (mode() === 'demo' ? 'demo-secret' : ''); },
  get apiBase() { return (process.env.MEETHOUR_API_BASE || 'https://api.meethour.io').replace(/\/$/, ''); },
  get domain() { return process.env.MEETHOUR_CONFERENCE_DOMAIN || 'meethour.io'; },
  get sdkRelease() { return process.env.MEETHOUR_SDK_RELEASE || 'v2.4.6'; },
  get demoUrl() { return process.env.MEETHOUR_DEMO_TOKEN_URL || 'https://api.meethour.io/api/v1.2/starter-kits/demo/token'; },
  get hostCode() { return process.env.HOST_ACCESS_CODE || (mode() === 'demo' ? 'demo' : ''); },
  get timezone() { return process.env.KIT_TIMEZONE || 'UTC'; },
  get joinEarlyMinutes() { return Number(process.env.KIT_JOIN_EARLY_MINUTES || 10); },
  /** The kit's public address; empty = the address of the request (phones and emulators reach it by their own address). */
  get publicUrl() { return (process.env.KIT_PUBLIC_URL || '').replace(/\/$/, ''); },
  get stripeSecretKey() { return process.env.STRIPE_SECRET_KEY ?? ''; },
  get stripeWebhookSecret() { return process.env.STRIPE_WEBHOOK_SECRET ?? ''; },
  get stripeApiBase() { return (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, ''); },
};

/**
 * What this use case takes payments for, and how: Stripe Checkout when STRIPE_SECRET_KEY is set, otherwise test payments
 * (marked paid at once, nothing charged). null when the use case takes no payments.
 */
export function payments(): { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null } | null {
  const p = useCase().payment;
  if (!p) return null;
  const price = p.mode === 'booking' ? (Number(process.env.KIT_PRICE) > 0 ? Math.round(Number(process.env.KIT_PRICE)) : p.price ?? 0) : null;
  const currency = (process.env.KIT_CURRENCY || p.currency || products()[0]?.currency || 'USD').toUpperCase();
  return { provider: env.stripeSecretKey ? 'stripe' : 'test', mode: p.mode, price, currency, label: p.label ?? null };
}

/** The products of a use case that sells (kit.config.json "products" replaces the catalog's list). */
export function products(): Product[] {
  const u = useCase();
  if (u.payment?.mode !== 'products') return [];
  const own = load().config.products;
  return (Array.isArray(own) && own.length ? own : u.products ?? []).filter((p) => p && p.id && p.name && Number(p.price) > 0);
}

export function mode(): 'live' | 'demo' {
  return process.env.MEETHOUR_CLIENT_ID && process.env.MEETHOUR_CLIENT_SECRET && process.env.MEETHOUR_USERNAME && process.env.MEETHOUR_PASSWORD
    ? 'live' : 'demo';
}
