// Kit configuration: which theme and use case this app is (KIT_THEME / KIT_USE_CASE in .env over kit.config.json),
// read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), the kit's
// environment (contract/kit-api.md "Environment"), demo or live mode, and what the use case takes payments for.
import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { appRoot, setting } from './settings';
import { fillWith, type Vars } from './text';
import type { Catalog, KitConfigFile, Payments, Product, SessionKind, Theme, UseCase } from './types';

const HEX = /^#[0-9a-f]{6}$/i;

/** JSON files read once and again when they change (edit kit.config.json, reload the page). */
const files = new Map<string, { mtime: number; value: any }>();
function readJson<T>(path: string, fallback?: T): T {
  if (!existsSync(path)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${path} is missing. Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack nestjs`);
  }
  const mtime = statSync(path).mtimeMs;
  const hit = files.get(path);
  if (hit && hit.mtime === mtime) return hit.value as T;
  const value = JSON.parse(readFileSync(path, 'utf8'));
  files.set(path, { mtime, value });
  return value as T;
}

@Injectable()
export class KitConfigService {
  catalog(): Catalog {
    return readJson<Catalog>(setting('KIT_CATALOG_PATH') || join(appRoot(), 'kit', 'catalog.json'));
  }

  /** kit.config.json: theme, useCase, appName, brand (my-brand kits), products, conference (Studio choices). */
  file(): KitConfigFile {
    return readJson<KitConfigFile>(setting('KIT_CONFIG_PATH') || join(appRoot(), 'kit.config.json'), {});
  }

  /** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
  theme(): Theme {
    const c = this.catalog();
    const key = setting('KIT_THEME') || this.file().theme || 'clinic';
    if (key === 'my-brand') return this.brandTheme(c.themes.find((t) => t.key === 'corporate') ?? c.themes[0]);
    return c.themes.find((t) => t.key === key) ?? c.themes.find((t) => t.key === 'clinic') ?? c.themes[0];
  }

  /**
   * "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
   * download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets
   * every colour: primary_hover is the same colour and dark is it 55% of the way to black.
   */
  private brandTheme(base: Theme): Theme {
    const brand = this.file().brand ?? {};
    const hex = (v: string) => (HEX.test(v) ? v.toLowerCase() : undefined);
    const envPrimary = hex(setting('KIT_BRAND_PRIMARY'));
    const primary = envPrimary ?? brand.colors?.primary ?? base.colors.primary;
    const accent = hex(setting('KIT_BRAND_ACCENT')) ?? brand.colors?.accent ?? base.colors.accent;
    const colors = envPrimary
      ? { primary, primary_hover: primary, dark: mixDark(primary), accent, on_primary: '#ffffff' }
      : { ...base.colors, ...(brand.colors ?? {}), accent };
    const envLogo = setting('KIT_BRAND_LOGO_URL');
    return {
      ...base, ...brand, key: 'my-brand', name: setting('KIT_BRAND_NAME') || brand.name || base.name, colors,
      logo: envLogo.startsWith('https://') ? envLogo : brand.logo ?? null,
      texts: { ...base.texts, ...stripEmpty(brand.texts ?? {}) },
    } as Theme;
  }

  useCase(): UseCase {
    const c = this.catalog();
    const key = setting('KIT_USE_CASE') || this.file().useCase || this.theme().defaultUseCase || 'telehealth';
    return c.useCases[key] ?? c.useCases.telehealth;
  }

  appName(): string {
    const f = this.file();
    const mine = (setting('KIT_THEME') || f.theme) === 'my-brand';
    return setting('KIT_APP_NAME') || f.appName || (mine ? setting('KIT_BRAND_NAME') || f.brand?.name : '') || this.theme().name;
  }

  /** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
  vars(): Vars {
    const u = this.useCase();
    return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
  }

  /** Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter. */
  fill(text: string | undefined, extra: Vars = {}): string {
    return fillWith(text, { ...this.vars(), ...extra });
  }

  /** Which session kind the use case's flow books. */
  sessionKind(): SessionKind {
    return ({ one_to_one: 'slot', queue: 'queue', group: 'group', webinar: 'webinar' } as const)[this.useCase().flow] ?? 'slot';
  }

  mode(): 'live' | 'demo' {
    return this.env.clientId && this.env.clientSecret && this.env.username && this.env.password ? 'live' : 'demo';
  }

  /** The kit's .env (contract/kit-api.md "Environment"), with the documented defaults. */
  readonly env = {
    get clientId() { return setting('MEETHOUR_CLIENT_ID'); },
    get clientSecret() { return setting('MEETHOUR_CLIENT_SECRET'); },
    get username() { return setting('MEETHOUR_USERNAME'); },
    get password() { return setting('MEETHOUR_PASSWORD'); },
    get apiKey() { return setting('MEETHOUR_API_KEY'); },
    get apiBase() { return (setting('MEETHOUR_API_BASE') || 'https://api.meethour.io').replace(/\/+$/, ''); },
    get domain() { return setting('MEETHOUR_CONFERENCE_DOMAIN') || 'meethour.io'; },
    get sdkRelease() { return setting('MEETHOUR_SDK_RELEASE') || 'v2.4.6'; },
    get demoUrl() { return setting('MEETHOUR_DEMO_TOKEN_URL') || 'https://api.meethour.io/api/v1.2/starter-kits/demo/token'; },
    get timezone() { return validTimeZone(setting('KIT_TIMEZONE')) ?? 'UTC'; },
    get joinEarlyMinutes() { const n = Number(setting('KIT_JOIN_EARLY_MINUTES')); return setting('KIT_JOIN_EARLY_MINUTES') !== '' && Number.isFinite(n) ? n : 10; },
    /** The kit's public address without the trailing slash; '' = the address of the request. */
    get publicUrl() { return setting('KIT_PUBLIC_URL').replace(/\/+$/, ''); },
    get stripeSecretKey() { return setting('STRIPE_SECRET_KEY'); },
    get stripeWebhookSecret() { return setting('STRIPE_WEBHOOK_SECRET'); },
    get stripeApiBase() { return (setting('STRIPE_API_BASE') || 'https://api.stripe.com').replace(/\/+$/, ''); },
  };

  /** MEETHOUR_WEBHOOK_SECRET (demo mode: "demo-secret"). */
  webhookSecret(): string {
    return setting('MEETHOUR_WEBHOOK_SECRET') || (this.mode() === 'demo' ? 'demo-secret' : '');
  }

  /** HOST_ACCESS_CODE (demo mode: "demo"); live mode without one: nobody can sign in as host. */
  hostCode(): string {
    return setting('HOST_ACCESS_CODE') || (this.mode() === 'demo' ? 'demo' : '');
  }

  // ---- Payments (contract "Use case features" › Payments) -----------------------------------------------------

  /**
   * What this use case takes payments for, and how: Stripe Checkout when STRIPE_SECRET_KEY is set, otherwise test
   * payments (marked paid at once, nothing charged). null when the use case takes no payments.
   */
  payments(): Payments | null {
    const p = this.useCase().payment;
    if (!p || (p.mode !== 'booking' && p.mode !== 'products')) return null;
    const provider = this.env.stripeSecretKey ? 'stripe' : 'test';
    if (p.mode === 'products') return { provider, mode: 'products', price: null, currency: this.products()[0]?.currency ?? null, label: null };
    const price = /^\d+$/.test(setting('KIT_PRICE')) && Number(setting('KIT_PRICE')) > 0 ? Number(setting('KIT_PRICE')) : Math.max(0, Math.round(Number(p.price) || 0));
    const currency = /^[A-Za-z]{3}$/.test(setting('KIT_CURRENCY')) ? setting('KIT_CURRENCY').toUpperCase() : (p.currency || 'USD').toUpperCase();
    return { provider, mode: 'booking', price, currency, label: p.label ?? 'Booking' };
  }

  /** Paid bookings: a new booking is unpaid until the guest pays. */
  paidBookings(): boolean {
    const p = this.payments();
    return p?.mode === 'booking' && (p.price ?? 0) > 0;
  }

  /** The products for sale (payment.mode "products"): kit.config.json "products" replaces the use case's list. */
  products(): Product[] {
    const u = this.useCase();
    if (u.payment?.mode !== 'products') return [];
    const own = this.file().products;
    const list = Array.isArray(own) && own.length ? own : u.products ?? [];
    const out: Product[] = [];
    for (const p of list) {
      const id = p && (typeof p.id === 'string' || typeof p.id === 'number') ? String(p.id).trim() : '';
      const price = Math.round(Number(p?.price));
      if (!id || !(price > 0)) continue;
      const currency = String(p.currency ?? '').toUpperCase();
      const image = String(p.imageUrl ?? p.image ?? '');
      out.push({
        id: id.slice(0, 64), name: String(p.name || id).slice(0, 120), description: String(p.description ?? '').slice(0, 300), price,
        currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD', imageUrl: /^(https:\/\/|\/)/.test(image) ? image : '',
      });
    }
    return out;
  }
}

/** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
export function mixDark(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16);
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.45).toString(16).padStart(2, '0')).join('');
}

function validTimeZone(tz: string): string | null {
  if (!tz) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

function stripEmpty<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null))) as Partial<T>;
}
