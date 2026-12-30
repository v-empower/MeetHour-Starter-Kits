// Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
// read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fillWith, type Vars } from './fill';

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
}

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
}

export interface ConfigOption { key: string; kind: 'bool' | 'int' | 'enum'; label: string; values?: string[]; min?: number; max?: number }

interface Catalog {
  version: string; themes: Theme[]; useCases: Record<string, UseCase>;
  conference: { toolbar: { value: string; label: string }[]; configOptions: ConfigOption[] };
}
type Settings = Record<string, any>;
export interface KitConfig {
  theme?: string; useCase?: string; appName?: string; brand?: Partial<Theme> & { name?: string };
  // Conference UI Settings (ui) / Config Settings (config) for every join; account = the customer's saved settings.
  conference?: { ui?: Settings; config?: Settings; account?: { ui?: Settings; config?: Settings }; themeColors?: boolean };
}

const root = process.cwd();
let cache: { catalog: Catalog; config: KitConfig } | null = null;

function load() {
  if (!cache || process.env.NODE_ENV === 'test') {
    cache = {
      catalog: JSON.parse(readFileSync(/*turbopackIgnore: true*/ join(root, 'kit/catalog.json'), 'utf8')),
      config: JSON.parse(readFileSync(/*turbopackIgnore: true*/ join(root, 'kit.config.json'), 'utf8')),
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
  if (key === 'my-brand' && config.brand) {
    const base = c.themes.find((t) => t.key === 'corporate') ?? c.themes[0];
    return { ...base, ...config.brand, key: 'my-brand', texts: { ...base.texts, ...stripEmpty(config.brand.texts ?? {}) } } as Theme;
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
  return process.env.KIT_APP_NAME || config.appName || (config.theme === 'my-brand' && config.brand?.name) || theme().name;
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
  get publicUrl() { return (process.env.KIT_PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, ''); },
};

export function mode(): 'live' | 'demo' {
  return process.env.MEETHOUR_CLIENT_ID && process.env.MEETHOUR_CLIENT_SECRET && process.env.MEETHOUR_USERNAME && process.env.MEETHOUR_PASSWORD
    ? 'live' : 'demo';
}
