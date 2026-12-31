// Shapes shared by the server (app/.server) and the pages: the catalog's themes and use cases, and the kit API's
// objects (contract/kit-api.md 1.1) as the pages receive them.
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

export type Texts = Record<string, string>;

export interface Copy {
  cta: string;
  steps: Pair[];
  book: Texts;
  waiting: Texts & { tips?: string[] };
  visit: Texts;
  host: Texts;
  pay?: Texts;
  shop?: Texts;
  observer?: Texts;
  plan?: Texts;
  demo?: Texts;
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

/** GET /api/kit/products */
export interface PublicProduct { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }

export interface PublicSession { id: string; title: string; kind: string; startsAt: string; durationMin: number; capacity: number; seatsLeft: number; status: string; hasMeeting: boolean }

export interface PublicBooking {
  id: string; sessionId: string; name: string; email: string; notes: string; status: string;
  paymentStatus: 'none' | 'unpaid' | 'paid'; amount?: number; currency?: string; createdAt: string; updatedAt: string;
}

export interface PublicOrder {
  id: string; productId: string; productName: string; quantity: number; amount: number; currency: string;
  buyerName: string; buyerEmail: string; status: 'unpaid' | 'paid'; createdAt: string; paidAt: string | null;
}

export interface PaymentsInfo { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null }

/** The join answer: what the Meet Hour SDKs need. */
export interface Join {
  domain: string; meetingId: string; jwt: string; passcode: string; apiKey: string; displayName: string;
  role: 'host' | 'guest' | 'observer'; demo: boolean; observerVisible?: boolean; expiresAt?: string; apiBase: string; scriptUrl: string;
  conference: { toolbar: string[]; config: Record<string, unknown>; featureFlags: Record<string, boolean> };
  joinUrl: string;
}

/** The shop panel (payment.mode "products"): products, texts and the payment provider. */
export interface ShopData { products: PublicProduct[]; copy: Texts; pay: Texts; provider: 'stripe' | 'test'; vars: Record<string, string>; icons: { gift: string; info: string } }

/** What the payment step of a paid booking needs (waiting room and meeting page). */
export interface PayData { pay: Texts; payments: PaymentsInfo; icon: string }
