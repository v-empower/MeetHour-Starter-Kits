// The kit's data shapes: the catalog (themes, use cases), kit.config.json and the answers of GET /api/kit/config.
// Shared by the server (server/utils) and the pages (app/).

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
/** A product as the kit API answers it. */
export interface PublicProduct { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }
export interface Payment { mode: 'booking' | 'products'; price?: number; currency?: string; label?: string }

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
  // Use case features (contract/kit-api.md "Use case features").
  payment?: Payment | null;
  products?: Product[];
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

type Settings = Record<string, any>;

/** kit.config.json (written by scripts/create-kit.mjs and the Meet Hour Studio download). */
export interface KitConfig {
  theme?: string;
  useCase?: string;
  appName?: string;
  brand?: Partial<Theme> & { name?: string };
  /** Replaces the use case's product list (live shopping, fundraising). */
  products?: Product[];
  // Conference UI Settings (ui) / Config Settings (config) for every join; account = the customer's saved settings.
  conference?: { ui?: Settings; config?: Settings; account?: { ui?: Settings; config?: Settings }; themeColors?: boolean };
}

export interface Payments {
  provider: 'stripe' | 'test';
  mode: 'booking' | 'products';
  price: number | null;
  currency: string;
  label: string | null;
}

/** GET /api/kit/config: what the pages and the mobile apps start from. */
export interface ConfigAnswer {
  mode: 'live' | 'demo';
  appName: string;
  theme: Theme & { photoUrl: string };
  useCase: UseCase;
  brand: (Partial<Theme> & { name?: string }) | null;
  conference: { domain: string };
  hostCodeHint: string | null;
  timezone: string;
  payments: Payments | null;
}

/** The words kit texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export type Vars = Record<string, string | number>;
