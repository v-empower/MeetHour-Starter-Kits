// The kit this app is: theme and use case from kit.config.json, read from kit/catalog.json (the 22 Meet Hour dashboard
// themes and the use cases with their texts). Both files are written by the kit generator (scripts/create-kit.mjs) and
// built into the app. The packaged copy draws the first screen at once; the kit server's GET /api/kit/config replaces
// it when it answers, so the app always follows the backend's theme and use case (KIT_THEME / KIT_USE_CASE included).
import bundledCatalog from '../../kit/catalog.json';
import bundledConfig from '../../kit.config.json';
import { fillWith, type Vars } from './fill';

export type Pair = [string, string];

export interface Theme {
  key: string;
  name: string;
  group?: string | null;
  summary: string;
  tagline: string;
  icon: string;
  colors: { primary: string; primary_hover: string; dark: string; accent: string; on_primary?: string };
  photo: string;
  photoUrl?: string;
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
  // 1.1 (use case features); older catalogs lack them, src/features.ts fills the gaps.
  pay?: Record<string, string>;
  shop?: Record<string, string>;
  observer?: Record<string, string>;
  plan?: Record<string, string>;
  /** Demo-mode texts: what a booking means without a Meet Hour account, "Scheduled on Meet Hour" in live mode. */
  demo?: Record<string, string>;
}

/** What a use case takes payments for (contract "Payments"). Amounts in minor units (cents). */
export interface Payment { mode: 'booking' | 'products'; price?: number; currency?: string; label?: string }
/** A product in the catalog (the API answers imageUrl instead of image). */
export interface CatalogProduct { id: string; name: string; description?: string; price: number; currency: string; image?: string }

export type Flow = 'one_to_one' | 'queue' | 'group' | 'webinar';

export interface UseCase {
  key: string;
  name: string;
  shortName: string;
  summary: string;
  status?: string;
  plan?: string;
  flow: Flow;
  hostLabel: string;
  guestLabel: string;
  pages: string[];
  admit: boolean;
  copy: Copy;
  session: { noun: string; nounPlural: string; durationMin: number; capacity: number };
  conference?: { toolbar: string[]; ui: Record<string, unknown>; config: Record<string, unknown>; meeting_options: string[] };
  // Use case features (contract/kit-api.md "Use case features").
  payment?: Payment | null;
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
  apiUrl?: string;
  /** The web stack's port (written by the kit generator), used when apiUrl is empty. */
  apiPort?: number;
  /** "My brand" kits: name, logo, texts and colours over the corporate theme (colours may be just primary and accent). */
  brand?: Omit<Partial<Theme>, 'colors'> & { name?: string; colors?: Partial<Theme['colors']> };
}

export interface Kit {
  theme: Theme;
  useCase: UseCase;
  appName: string;
}

function stripEmpty<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null))) as Partial<T>;
}

/** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. */
export function resolveTheme(catalog: Catalog, config: KitConfig): Theme {
  const key = config.theme || 'clinic';
  if (key === 'my-brand' && config.brand) {
    const base = catalog.themes.find((t) => t.key === 'corporate') ?? catalog.themes[0];
    // Like the kit server: the brand's colours over the corporate palette (a brand may give only primary and accent).
    return {
      ...base, ...config.brand, key: 'my-brand', name: config.brand.name || base.name,
      colors: { ...base.colors, ...stripEmpty(config.brand.colors ?? {}) },
      texts: { ...base.texts, ...stripEmpty(config.brand.texts ?? {}) },
    } as Theme;
  }
  return catalog.themes.find((t) => t.key === key) ?? catalog.themes.find((t) => t.key === 'clinic') ?? catalog.themes[0];
}

export function resolveUseCase(catalog: Catalog, config: KitConfig, theme: Theme): UseCase {
  const key = config.useCase || theme.defaultUseCase || 'telehealth';
  return catalog.useCases[key] ?? catalog.useCases.telehealth;
}

export function resolveAppName(config: KitConfig, theme: Theme): string {
  return config.appName || (config.theme === 'my-brand' && config.brand?.name) || theme.name;
}

export function resolveKit(catalog: Catalog, config: KitConfig): Kit {
  const theme = resolveTheme(catalog, config);
  return { theme, useCase: resolveUseCase(catalog, config, theme), appName: resolveAppName(config, theme) };
}

export const catalog = bundledCatalog as unknown as Catalog;
export const kitConfig = bundledConfig as unknown as KitConfig;

/** The kit as bundled in the app (before the kit server has answered). */
export function bundledKit(): Kit {
  return resolveKit(catalog, kitConfig);
}

/** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export function vars(u: UseCase): Vars {
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

/** A fill() bound to a use case: fill('Book a {noun}') → 'Book a visit'. */
export function makeFill(u: UseCase) {
  const base = vars(u);
  return (text: string | undefined, extra: Vars = {}) => fillWith(text, { ...base, ...extra });
}

/** Where "Book" leads: the booking screen, or the host screen for kits without public booking. */
export function hasBooking(u: UseCase): boolean {
  return u.flow === 'queue' || u.pages.includes('book');
}

/**
 * The theme photo: served by the kit's web app at the address this app reaches it on (`<api>/themes/<key>.jpg`), or a
 * full URL from a my-brand kit.
 */
export function photoUrl(theme: Theme, apiBase: string): string | null {
  const photo = theme.photo || '';
  if (!photo) return null;
  if (/^https?:\/\//.test(photo)) return photo;
  return `${apiBase.replace(/\/$/, '')}/${photo.replace(/^\//, '')}`;
}

/**
 * The kit as the kit server describes it (GET /api/kit/config: theme, useCase, appName), or null when the answer is
 * not a usable kit (an older or different server). The server's answer wins over the bundled copy.
 */
export function kitFromServer(config: { theme?: Partial<Theme> | null; useCase?: Partial<UseCase> | null; appName?: string | null } | null | undefined): Kit | null {
  const theme = config?.theme;
  const useCase = config?.useCase;
  if (!theme?.colors?.primary || !theme.texts || !theme.key || !useCase?.copy || !useCase.flow || !useCase.session) return null;
  return { theme: theme as Theme, useCase: useCase as UseCase, appName: config?.appName || theme.name || 'Meet Hour' };
}
