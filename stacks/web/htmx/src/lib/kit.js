// Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
// read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), and the kit's
// environment (.env). Everything is read when asked for, so a changed .env value applies at once.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {[string, string]} Pair
 * @typedef {{ primary: string, primary_hover: string, dark: string, accent: string, on_primary: string }} Colors
 * @typedef {{ key: string, name: string, group: string | null, summary: string, tagline: string, icon: string,
 *   colors: Colors, photo: string, defaultUseCase?: string | null, logo?: string | null,
 *   texts: { title: string, text1: string, text2: string, features_title: string, features_text: string,
 *     video_title: string, video_text: string, features: Pair[], videofeatures: Pair[] },
 *   featureIcons: string[], videoFeatureIcons: string[] }} Theme
 * @typedef {{ cta: string, steps: Pair[], book: Record<string, string>, waiting: Record<string, any>,
 *   visit: Record<string, string>, host: Record<string, string>, pay?: Record<string, string>, shop?: Record<string, string>,
 *   observer?: Record<string, string>, plan?: Record<string, string>, demo?: Record<string, string> }} Copy
 * @typedef {{ id: string, name: string, description?: string, price: number, currency?: string, image?: string, imageUrl?: string }} Product
 * @typedef {{ key: string, name: string, shortName: string, summary: string, status: string, plan: string,
 *   flow: 'one_to_one' | 'queue' | 'group' | 'webinar', hostLabel: string, guestLabel: string, pages: string[],
 *   admit: boolean, copy: Copy, session: { noun: string, nounPlural: string, durationMin: number, capacity: number },
 *   payment?: { mode: 'booking' | 'products', price?: number, currency?: string, label?: string } | null,
 *   products?: Product[], observer?: boolean, whiteLabel?: boolean,
 *   conference: { toolbar: string[], ui: Record<string, string>, config: Record<string, string | number | boolean>,
 *     meeting_options: string[] } }} UseCase
 * @typedef {{ key: string, kind: 'bool' | 'int' | 'enum', label: string, values?: string[], min?: number, max?: number }} ConfigOption
 * @typedef {{ version: string, themes: Theme[], useCases: Record<string, UseCase>,
 *   conference: { toolbar: { value: string, label: string }[], configOptions: ConfigOption[] } }} Catalog
 * @typedef {Record<string, any>} Settings
 * @typedef {{ theme?: string, useCase?: string, appName?: string, brand?: Partial<Theme> & { name?: string },
 *   conference?: { ui?: Settings, config?: Settings, account?: { ui?: Settings, config?: Settings }, themeColors?: boolean },
 *   products?: Product[] }} KitConfig
 */

/** The app folder (web/ in a kit): kit.config.json, kit/, public/ and data/ are here. */
const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '');

const files = { catalog: join(root, 'kit', 'catalog.json'), config: join(root, 'kit.config.json') };
/** @type {{ catalog: Catalog, config: KitConfig } | null} */
let cache = null;

/** Read the kit from other files (tests give each test its own kit.config.json). */
function useKitFiles(/** @type {{ catalog?: string, config?: string }} */ paths) {
  Object.assign(files, paths);
  cache = null;
}

function load() {
  if (!cache) {
    if (!existsSync(files.catalog)) {
      throw new Error(`The theme catalog is missing (${files.catalog}). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack htmx`);
    }
    cache = {
      catalog: JSON.parse(readFileSync(files.catalog, 'utf8')),
      config: existsSync(files.config) ? JSON.parse(readFileSync(files.config, 'utf8')) ?? {} : {},
    };
  }
  return /** @type {{ catalog: Catalog, config: KitConfig }} */ (cache);
}

/** @returns {Catalog} */
function catalog() {
  return load().catalog;
}

/** @returns {KitConfig} */
function kitConfig() {
  return load().config;
}

/** An environment value, trimmed ('' when not set). */
const setting = (/** @type {string} */ name) => (process.env[name] ?? '').trim();

/**
 * The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes.
 * @returns {Theme}
 */
function theme() {
  const { catalog: c, config } = load();
  const key = setting('KIT_THEME') || config.theme || 'clinic';
  if (key === 'my-brand') {
    // "My brand": .env (KIT_BRAND_*, written by the Studio download) over kit.config.json brand over the corporate theme.
    const base = c.themes.find((t) => t.key === 'corporate') ?? c.themes[0];
    const brand = config.brand ?? {};
    const hex = (/** @type {string} */ v) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
    const envPrimary = hex(setting('KIT_BRAND_PRIMARY'));
    const primary = envPrimary ?? brand.colors?.primary ?? base.colors.primary;
    const accent = hex(setting('KIT_BRAND_ACCENT')) ?? brand.colors?.accent ?? base.colors.accent;
    const envColors = envPrimary ? { primary, primary_hover: primary, dark: mixDark(primary), accent, on_primary: '#ffffff' } : undefined;
    const envLogo = setting('KIT_BRAND_LOGO_URL');
    const logo = envLogo.startsWith('https://') ? envLogo : brand.logo ?? null;
    return /** @type {Theme} */ ({
      ...base, ...brand, key: 'my-brand', name: setting('KIT_BRAND_NAME') || brand.name || base.name,
      colors: envColors ?? { ...base.colors, ...(brand.colors ?? {}), accent }, logo,
      texts: { ...base.texts, ...stripEmpty(brand.texts ?? {}) },
    });
  }
  return c.themes.find((t) => t.key === key) ?? /** @type {Theme} */ (c.themes.find((t) => t.key === 'clinic'));
}

/** @returns {UseCase} */
function useCase() {
  const { catalog: c, config } = load();
  const key = setting('KIT_USE_CASE') || config.useCase || theme().defaultUseCase || 'telehealth';
  return Object.hasOwn(c.useCases, key) ? c.useCases[key] : c.useCases.telehealth;
}

function appName() {
  const { config } = load();
  const mine = (setting('KIT_THEME') || config.theme) === 'my-brand';
  return setting('KIT_APP_NAME') || config.appName || (mine ? setting('KIT_BRAND_NAME') || config.brand?.name : '') || theme().name;
}

/** A colour 55% of the way to black (the brand's dark shade for footers and bands). */
function mixDark(/** @type {string} */ hex) {
  const n = parseInt(hex.slice(1, 7), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.45));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function stripEmpty(/** @type {Record<string, any>} */ o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null)));
}

/**
 * The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
 * @returns {Record<string, string>}
 */
function vars() {
  const u = useCase();
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

/** Fill {noun}, {host}, {time} ... in a kit text and start it with a capital letter (public kit.js fill() does the same). */
function fill(/** @type {string | null | undefined} */ text, /** @type {Record<string, string | number>} */ extra = {}) {
  const v = { ...vars(), ...extra };
  const out = String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(v, k) ? String(v[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function validTimeZone(/** @type {string} */ tz) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

/** @returns {'live' | 'demo'} */
function mode() {
  return setting('MEETHOUR_CLIENT_ID') && setting('MEETHOUR_CLIENT_SECRET') && setting('MEETHOUR_USERNAME') && setting('MEETHOUR_PASSWORD')
    ? 'live' : 'demo';
}

const env = {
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
  get timezone() { return validTimeZone(setting('KIT_TIMEZONE') || 'UTC'); },
  get joinEarlyMinutes() {
    const v = setting('KIT_JOIN_EARLY_MINUTES');
    return v !== '' && Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 10;
  },
  get stripeSecretKey() { return setting('STRIPE_SECRET_KEY'); },
  get stripeWebhookSecret() { return setting('STRIPE_WEBHOOK_SECRET'); },
  get stripeApiBase() { return (setting('STRIPE_API_BASE') || 'https://api.stripe.com').replace(/\/+$/, ''); },
  /** KIT_PRICE (minor units) and KIT_CURRENCY: override the use case's booking price; '' when not set. */
  get price() { return setting('KIT_PRICE'); },
  get currency() { return setting('KIT_CURRENCY'); },
  /** The kit's public address; empty = the address of the request (phones and emulators reach it by their own address). */
  get publicUrl() { return setting('KIT_PUBLIC_URL').replace(/\/+$/, ''); },
};

export { root, useKitFiles, catalog, kitConfig, theme, useCase, appName, mixDark, vars, fill, mode, env };
