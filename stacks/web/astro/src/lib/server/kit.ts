// Kit configuration: which theme and use case this app is (KIT_THEME / KIT_USE_CASE over kit.config.json), read from
// kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), the environment, demo or
// live mode, and the use case's payments and products.
import { join } from 'node:path';
import { appRoot, readJson, setting } from './settings';
import { fillWith, type Vars } from './text';

export type Pair = [string, string];
type Settings = Record<string, any>;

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

type Texts = Record<string, string>;
export interface Copy {
  cta: string;
  steps: Pair[];
  book: Texts;
  waiting: Record<string, string | string[]>;
  visit: Texts;
  host: Texts;
  pay?: Texts;
  shop?: Texts;
  observer?: Texts;
  plan?: Texts;
  demo?: Texts;
}

/** A product a use case sells (live shopping) or a gift amount (fundraising); amounts in minor units (cents). */
export interface CatalogProduct { id: string; name: string; description?: string; price: number; currency?: string; image?: string; imageUrl?: string }
/** A product over the API: { id, name, description, price, currency, imageUrl }. */
export interface Product { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }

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
  payment?: { mode: 'booking' | 'products'; price?: number; currency?: string; label?: string } | null;
  products?: CatalogProduct[];
  observer?: boolean;
  whiteLabel?: boolean;
}

export interface ConfigOption { key: string; kind: 'bool' | 'int' | 'enum'; label: string; values?: string[]; min?: number; max?: number }

export interface Catalog {
  version: string;
  themes: Theme[];
  useCases: Record<string, UseCase>;
  conference: { toolbar: { value: string; label: string }[]; configOptions: ConfigOption[] };
}

export interface KitConfig {
  theme?: string;
  useCase?: string;
  appName?: string;
  brand?: Partial<Theme> & { name?: string };
  /** Replaces the use case's product list (live shopping, fundraising). */
  products?: CatalogProduct[];
  // Conference UI Settings (ui) / Config Settings (config) for every join; account = the customer's saved settings.
  conference?: { ui?: Settings; config?: Settings; account?: { ui?: Settings; config?: Settings }; themeColors?: boolean };
}

export function catalog(): Catalog {
  return readJson<Catalog>(join(appRoot(), 'kit', 'catalog.json'));
}

/** kit.config.json: theme, useCase, appName, brand (my-brand kits), products, conference (Studio choices). */
export function kitConfig(): KitConfig {
  return readJson<KitConfig>(join(appRoot(), 'kit.config.json'), {});
}

const HEX6 = /^#[0-9a-f]{6}$/i;
const hex = (v?: string) => (v && HEX6.test(v.trim()) ? v.trim().toLowerCase() : undefined);

/** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
export function theme(): Theme {
  const c = catalog();
  const config = kitConfig();
  const key = setting('KIT_THEME') || config.theme || 'clinic';
  if (key === 'my-brand') return brandTheme(c.themes.find((t) => t.key === 'corporate') ?? c.themes[0], config);
  return c.themes.find((t) => t.key === key) ?? c.themes.find((t) => t.key === 'clinic') ?? c.themes[0];
}

/**
 * "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
 * download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets all
 * the colours: primary_hover is the same colour and dark is it 55% of the way to black.
 */
function brandTheme(base: Theme, config: KitConfig): Theme {
  const brand = config.brand ?? {};
  const envPrimary = hex(setting('KIT_BRAND_PRIMARY'));
  const accent = hex(setting('KIT_BRAND_ACCENT')) ?? brand.colors?.accent ?? base.colors.accent;
  const colors = envPrimary
    ? { primary: envPrimary, primary_hover: envPrimary, dark: mixDark(envPrimary), accent, on_primary: '#ffffff' }
    : { ...base.colors, ...(brand.colors ?? {}), accent };
  const envLogo = setting('KIT_BRAND_LOGO_URL');
  const logo = envLogo.startsWith('https://') ? envLogo : brand.logo ?? null;
  return {
    ...base, ...brand, key: 'my-brand', name: setting('KIT_BRAND_NAME') || brand.name || base.name, colors, logo,
    texts: { ...base.texts, ...stripEmpty(brand.texts ?? {}) },
  } as Theme;
}

/** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
function mixDark(color: string): string {
  const n = parseInt(color.slice(1), 16);
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.45).toString(16).padStart(2, '0')).join('');
}

function stripEmpty<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null))) as Partial<T>;
}

export function useCase(): UseCase {
  const c = catalog();
  const key = setting('KIT_USE_CASE') || kitConfig().useCase || theme().defaultUseCase || 'telehealth';
  return c.useCases[key] ?? c.useCases.telehealth;
}

export function appName(): string {
  const config = kitConfig();
  const mine = (setting('KIT_THEME') || config.theme) === 'my-brand';
  return setting('KIT_APP_NAME') || config.appName || (mine ? setting('KIT_BRAND_NAME') || config.brand?.name : '') || theme().name;
}

/** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export function vars(): Vars {
  const u = useCase();
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

/** Fill {noun}, {host}, {guest} ... in a text. */
export function fill(text: string | undefined | null, extra: Vars = {}): string {
  return fillWith(text, { ...vars(), ...extra });
}

export function mode(): 'live' | 'demo' {
  return setting('MEETHOUR_CLIENT_ID') && setting('MEETHOUR_CLIENT_SECRET') && setting('MEETHOUR_USERNAME') && setting('MEETHOUR_PASSWORD') ? 'live' : 'demo';
}

function validTimezone(tz: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/** The kit's .env values (contract/kit-api.md › Environment). */
export const env = {
  get clientId() { return setting('MEETHOUR_CLIENT_ID'); },
  get clientSecret() { return setting('MEETHOUR_CLIENT_SECRET'); },
  get username() { return setting('MEETHOUR_USERNAME'); },
  get password() { return setting('MEETHOUR_PASSWORD'); },
  get apiKey() { return setting('MEETHOUR_API_KEY'); },
  get webhookSecret() { return setting('MEETHOUR_WEBHOOK_SECRET') || (mode() === 'demo' ? 'demo-secret' : ''); },
  get apiBase() { return (setting('MEETHOUR_API_BASE') || 'https://api.meethour.io').replace(/\/+$/, ''); },
  get domain() { return setting('MEETHOUR_CONFERENCE_DOMAIN') || 'meethour.io'; },
  get sdkRelease() { return setting('MEETHOUR_SDK_RELEASE') || 'v2.4.6'; },
  get demoUrl() { return setting('MEETHOUR_DEMO_TOKEN_URL') || 'https://api.meethour.io/api/v1.2/starter-kits/demo/token'; },
  get hostCode() { return setting('HOST_ACCESS_CODE') || (mode() === 'demo' ? 'demo' : ''); },
  get timezone() { return validTimezone(setting('KIT_TIMEZONE') || 'UTC'); },
  get joinEarlyMinutes() { const v = Number(setting('KIT_JOIN_EARLY_MINUTES')); return setting('KIT_JOIN_EARLY_MINUTES') !== '' && Number.isFinite(v) ? v : 10; },
  /** The kit's public address; empty = the address of the request (phones and emulators reach it by their own address). */
  get publicUrl() { return setting('KIT_PUBLIC_URL').replace(/\/+$/, ''); },
  get stripeSecretKey() { return setting('STRIPE_SECRET_KEY'); },
  get stripeWebhookSecret() { return setting('STRIPE_WEBHOOK_SECRET'); },
  get stripeApiBase() { return (setting('STRIPE_API_BASE') || 'https://api.stripe.com').replace(/\/+$/, ''); },
};

export interface Payments { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null }

/**
 * What this use case takes payments for, and how: Stripe Checkout when STRIPE_SECRET_KEY is set, otherwise test
 * payments (marked paid at once, nothing charged). null when the use case takes no payments.
 */
export function payments(): Payments | null {
  const p = useCase().payment;
  if (!p || (p.mode !== 'booking' && p.mode !== 'products')) return null;
  const provider = env.stripeSecretKey ? 'stripe' : 'test';
  if (p.mode === 'products') return { provider, mode: 'products', price: null, currency: products()[0]?.currency ?? 'USD', label: null };
  const price = /^\d+$/.test(setting('KIT_PRICE')) && Number(setting('KIT_PRICE')) > 0 ? Number(setting('KIT_PRICE')) : Math.max(0, Math.round(p.price ?? 0));
  const currency = setting('KIT_CURRENCY').toUpperCase();
  return { provider, mode: 'booking', price, currency: /^[A-Z]{3}$/.test(currency) ? currency : (p.currency || 'USD').toUpperCase(), label: p.label ?? 'Booking' };
}

/** Paid bookings: a new booking is unpaid until the guest pays. */
export function paidBookings(): boolean {
  const p = payments();
  return p?.mode === 'booking' && (p.price ?? 0) > 0;
}

/** The products for sale (payment.mode "products"): kit.config.json "products" replaces the use case's list. */
export function products(): Product[] {
  const u = useCase();
  if (u.payment?.mode !== 'products') return [];
  const own = kitConfig().products;
  const list = Array.isArray(own) && own.length ? own : u.products ?? [];
  const out: Product[] = [];
  for (const p of list) {
    const id = p && (typeof p.id === 'string' || typeof p.id === 'number') ? String(p.id).trim() : '';
    const price = Math.round(Number(p?.price));
    if (!id || !(price > 0)) continue;
    const currency = String(p.currency ?? '').toUpperCase();
    const image = String(p.imageUrl ?? p.image ?? '');
    out.push({
      id: id.slice(0, 64), name: String(p.name ?? id).slice(0, 120), description: String(p.description ?? '').slice(0, 300), price,
      currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD', imageUrl: /^(https:\/\/|\/)/.test(image) ? image : '',
    });
  }
  return out;
}
