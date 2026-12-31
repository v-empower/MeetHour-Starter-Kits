// The shapes of kit/catalog.json, kit.config.json and the kit's own records (contract/kit-api.md "Objects").

export type Pair = [string, string];
export type Flow = 'one_to_one' | 'queue' | 'group' | 'webinar';
export type SessionKind = 'slot' | 'group' | 'webinar' | 'queue';
export type Settings = Record<string, any>;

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
  waiting: Record<string, any>;
  visit: Record<string, string>;
  host: Record<string, string>;
  pay?: Record<string, string>;
  shop?: Record<string, string>;
  observer?: Record<string, string>;
  plan?: Record<string, string>;
  demo?: Record<string, string>;
}

/** A product a use case sells (live shopping) or a gift amount (fundraising); amounts in minor units (cents). */
export interface CatalogProduct { id: string; name: string; description?: string; price: number; currency?: string; image?: string; imageUrl?: string }
/** A product over the kit API. */
export interface Product { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }
export interface Payment { mode: 'booking' | 'products'; price?: number; currency?: string; label?: string }
export interface Payments { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string | null; label: string | null }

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

export interface KitConfigFile {
  theme?: string;
  useCase?: string;
  appName?: string;
  brand?: Partial<Theme> & { name?: string };
  /** Replaces the use case's product list (live shopping, fundraising). */
  products?: CatalogProduct[];
  /** Conference UI Settings (ui) / Config Settings (config) for every join; account = the customer's saved settings. */
  conference?: { ui?: Settings; config?: Settings; account?: { ui?: Settings; config?: Settings }; themeColors?: boolean };
}

// ---- The kit's own records (data/kit-store.json) ----------------------------------------------------------------

export interface Session {
  id: string;
  title: string;
  kind: SessionKind;
  startsAt: string;
  durationMin: number;
  capacity: number;
  status: 'scheduled' | 'live' | 'ended';
  createdAt: string;
  // Never sent to browsers:
  meetingId?: string;
  passcode?: string;
  demoExpiresAt?: string;
}

export interface Booking {
  id: string;
  sessionId: string;
  name: string;
  email: string;
  notes: string;
  status: 'booked' | 'waiting' | 'admitted' | 'joined' | 'left' | 'cancelled';
  paymentStatus: 'none' | 'unpaid' | 'paid';
  amount?: number;
  currency?: string;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // Never sent to browsers:
  tokenHash: string;
  checkoutId?: string;
}

/** One purchase of a product (live shopping) or one gift (fundraising). */
export interface Order {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  amount: number;
  currency: string;
  buyerName: string;
  buyerEmail: string;
  status: 'unpaid' | 'paid';
  createdAt: string;
  paidAt: string | null;
  // Never sent to browsers:
  tokenHash: string;
  checkoutId?: string;
}

export interface WebhookEvent { id: string; type: string; meetingId: string; receivedAt: string; verified: boolean; data: unknown }

export interface Db {
  sessions: Session[];
  bookings: Booking[];
  orders: Order[];
  events: WebhookEvent[];
  seeded: string | null;
  settings: { conference?: HostConferenceChoice };
}

/** The host's choices on the Meeting settings tab. */
export interface HostConferenceChoice {
  toolbar?: string[];
  config?: Record<string, string | number | boolean>;
  themeColors?: boolean;
  configSource?: 'kit' | 'account';
}
