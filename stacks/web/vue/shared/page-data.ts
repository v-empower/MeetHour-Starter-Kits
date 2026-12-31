// What the server writes into every page (index.html, <script id="kit-data">) for the Vue app: the theme, the use
// case's texts and flow, the time zone, and the few icons the theme uses. The same for every page, so moving between
// pages needs no extra request.
import type { Vars } from './fill';

export type Pair = [string, string];

export interface PageTheme {
  key: string;
  name: string;
  icon: string;
  logo: string | null;
  /** The banner photo's URL (/themes/clinic.jpg, or an https:// address). */
  photo: string;
  summary: string;
  texts: {
    title: string; text1: string; text2: string; features_title: string; features_text: string;
    video_title: string; video_text: string; features: Pair[]; videofeatures: Pair[];
  };
  featureIcons: string[];
  videoFeatureIcons: string[];
  colors: { primary: string; dark: string; accent: string };
}

export interface PageUseCase {
  key: string;
  name: string;
  shortName: string;
  summary: string;
  flow: 'one_to_one' | 'queue' | 'group' | 'webinar';
  admit: boolean;
  pages: string[];
  hostLabel: string;
  guestLabel: string;
  /** The Meet Hour plan live mode needs (developer, webinar). */
  plan: string;
  observer: boolean;
  whiteLabel: boolean;
  copy: {
    cta: string;
    steps: Pair[];
    book: Record<string, string>;
    waiting: Record<string, any> & { tips?: string[] };
    visit: Record<string, string>;
    host: Record<string, string>;
    pay: Record<string, string>;
    shop: Record<string, string>;
    observer: Record<string, string>;
    plan: Record<string, string>;
    demo: Record<string, string>;
  };
  session: { noun: string; nounPlural: string; durationMin: number; capacity: number };
}

/** How the kit takes payments (GET /api/kit/config → payments); null when the use case takes none. */
export interface Payments { provider: 'stripe' | 'test'; mode: 'booking' | 'products'; price: number | null; currency: string; label: string | null }

/** A product over the API (prices in minor units, e.g. cents). */
export interface Product { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }

export interface PageData {
  appName: string;
  mode: 'live' | 'demo';
  timezone: string;
  /** The host code shown on the sign-in form in demo mode, else null. */
  hint: string | null;
  vars: Vars;
  theme: PageTheme;
  useCase: PageUseCase;
  payments: Payments | null;
  products: Product[];
  /** Feather icon bodies (the inside of the <svg>) by name, for the icons this theme uses. */
  icons: Record<string, string>;
}
