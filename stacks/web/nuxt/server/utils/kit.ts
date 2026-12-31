// Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
// read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), and the settings
// from the environment (.env). Server only.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Catalog, KitConfig, Payments, Product, Theme, UseCase, Vars } from '../../shared/types/kit';
import { fillWith, varsFor } from '../../shared/utils/fill';

/**
 * Settings: the process environment (Docker's env_file, the shell) first, then the kit folder's .env and web/.env.
 * Read here at runtime, so `npm start` (node .output/server/index.mjs) without Docker uses the kit's .env too.
 */
let fileEnv: Record<string, string> | null = null;
function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) v = v.slice(1, -1).replace(/\\(["\\$])/g, '$1');
    else if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}
export function setting(name: string): string | undefined {
  const fromProcess = process.env[name];
  if (fromProcess !== undefined && fromProcess !== '') return fromProcess;
  if (!fileEnv || process.env.NODE_ENV === 'test') {
    fileEnv = process.env.NODE_ENV === 'test' ? {} : { ...readEnvFile(join(process.cwd(), '..', '.env')), ...readEnvFile(join(process.cwd(), '.env')) };
  }
  return fileEnv[name] ?? fromProcess;
}

const root = process.cwd();
let cache: { catalog: Catalog; config: KitConfig } | null = null;

function load() {
  if (!cache || setting('NODE_ENV') === 'test') {
    cache = {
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
  const key = setting('KIT_THEME') || config.theme || 'clinic';
  if (key === 'my-brand') {
    // "My brand": .env (KIT_BRAND_*, written by the Studio download) over kit.config.json brand over the corporate theme.
    const base = c.themes.find((t) => t.key === 'corporate') ?? c.themes[0];
    const brand = config.brand ?? {};
    const hex = (v?: string) => (v && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : undefined);
    const primary = hex(setting('KIT_BRAND_PRIMARY')) ?? brand.colors?.primary ?? base.colors.primary;
    const accent = hex(setting('KIT_BRAND_ACCENT')) ?? brand.colors?.accent ?? base.colors.accent;
    const envColors = hex(setting('KIT_BRAND_PRIMARY'))
      ? { primary, primary_hover: primary, dark: mixDark(primary), accent, on_primary: '#ffffff' } : undefined;
    const logo = (setting('KIT_BRAND_LOGO_URL') || '').startsWith('https://') ? setting('KIT_BRAND_LOGO_URL') : brand.logo ?? null;
    return {
      ...base, ...brand, key: 'my-brand', name: setting('KIT_BRAND_NAME') || brand.name || base.name,
      colors: envColors ?? { ...base.colors, ...(brand.colors ?? {}), accent }, logo,
      texts: { ...base.texts, ...stripEmpty(brand.texts ?? {}) },
    } as Theme;
  }
  return c.themes.find((t) => t.key === key) ?? c.themes.find((t) => t.key === 'clinic')!;
}

export function useCase(): UseCase {
  const { catalog: c, config } = load();
  const key = setting('KIT_USE_CASE') || config.useCase || theme().defaultUseCase || 'telehealth';
  return c.useCases[key] ?? c.useCases.telehealth;
}

export function appName(): string {
  const { config } = load();
  const mine = (setting('KIT_THEME') || config.theme) === 'my-brand';
  return setting('KIT_APP_NAME') || config.appName || (mine ? setting('KIT_BRAND_NAME') || config.brand?.name : '') || theme().name;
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
  return varsFor(useCase());
}

/** Fill {noun}, {host}, {guest} ... in a text. */
export function fill(text: string | undefined, extra: Vars = {}): string {
  return fillWith(text, { ...vars(), ...extra });
}

export const env = {
  get clientId() { return setting('MEETHOUR_CLIENT_ID') ?? ''; },
  get clientSecret() { return setting('MEETHOUR_CLIENT_SECRET') ?? ''; },
  get username() { return setting('MEETHOUR_USERNAME') ?? ''; },
  get password() { return setting('MEETHOUR_PASSWORD') ?? ''; },
  get apiKey() { return setting('MEETHOUR_API_KEY') ?? ''; },
  get webhookSecret() { return setting('MEETHOUR_WEBHOOK_SECRET') || (mode() === 'demo' ? 'demo-secret' : ''); },
  get apiBase() { return (setting('MEETHOUR_API_BASE') || 'https://api.meethour.io').replace(/\/$/, ''); },
  get domain() { return setting('MEETHOUR_CONFERENCE_DOMAIN') || 'meethour.io'; },
  get sdkRelease() { return setting('MEETHOUR_SDK_RELEASE') || 'v2.4.6'; },
  get demoUrl() { return setting('MEETHOUR_DEMO_TOKEN_URL') || 'https://api.meethour.io/api/v1.2/starter-kits/demo/token'; },
  get hostCode() { return setting('HOST_ACCESS_CODE') || (mode() === 'demo' ? 'demo' : ''); },
  get timezone() { return setting('KIT_TIMEZONE') || 'UTC'; },
  get joinEarlyMinutes() { return Number(setting('KIT_JOIN_EARLY_MINUTES') || 10); },
  /** The kit's public address; empty = the address of the request (phones and emulators reach it by their own address). */
  get publicUrl() { return (setting('KIT_PUBLIC_URL') || '').replace(/\/$/, ''); },
  get stripeSecretKey() { return setting('STRIPE_SECRET_KEY') ?? ''; },
  get stripeWebhookSecret() { return setting('STRIPE_WEBHOOK_SECRET') ?? ''; },
  get stripeApiBase() { return (setting('STRIPE_API_BASE') || 'https://api.stripe.com').replace(/\/$/, ''); },
};

/**
 * What this use case takes payments for, and how: Stripe Checkout when STRIPE_SECRET_KEY is set, otherwise test payments
 * (marked paid at once, nothing charged). null when the use case takes no payments.
 */
export function payments(): Payments | null {
  const p = useCase().payment;
  if (!p) return null;
  const price = p.mode === 'booking' ? (Number(setting('KIT_PRICE')) > 0 ? Math.round(Number(setting('KIT_PRICE'))) : p.price ?? 0) : null;
  const currency = (setting('KIT_CURRENCY') || p.currency || productList()[0]?.currency || 'USD').toUpperCase();
  return { provider: env.stripeSecretKey ? 'stripe' : 'test', mode: p.mode, price, currency, label: p.label ?? null };
}

/** The products of a use case that sells (kit.config.json "products" replaces the catalog's list). */
export function productList(): Product[] {
  const u = useCase();
  if (u.payment?.mode !== 'products') return [];
  const own = load().config.products;
  return (Array.isArray(own) && own.length ? own : u.products ?? []).filter((p) => p && p.id && p.name && Number(p.price) > 0);
}

export function mode(): 'live' | 'demo' {
  return setting('MEETHOUR_CLIENT_ID') && setting('MEETHOUR_CLIENT_SECRET') && setting('MEETHOUR_USERNAME') && setting('MEETHOUR_PASSWORD')
    ? 'live' : 'demo';
}
