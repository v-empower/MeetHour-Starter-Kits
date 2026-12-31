// The kit this app is: theme and use case from kit.config.json, read from kit/catalog.json (the 22 Meet Hour dashboard
// themes and the use cases with their texts). Both files are written by the kit generator (scripts/create-kit.mjs) and
// read by the main process (src/main/config.js). The bundled copy renders the first screen at once; the kit server's
// GET /api/kit/config replaces it when it answers, so the app always follows the backend's theme and use case
// (KIT_THEME / KIT_USE_CASE in its .env included).
import { fillWith } from './fill.js';

/**
 * @typedef {[string, string]} Pair
 * @typedef {{ key: string, name: string, group?: string|null, summary: string, tagline: string, icon: string,
 *   colors: { primary: string, primary_hover: string, dark: string, accent: string, on_primary?: string },
 *   photo: string, photoUrl?: string, defaultUseCase?: string|null, logo?: string|null,
 *   texts: { title: string, text1: string, text2: string, features_title: string, features_text: string,
 *     video_title: string, video_text: string, features: Pair[], videofeatures: Pair[] },
 *   featureIcons: string[], videoFeatureIcons: string[] }} Theme
 * @typedef {'one_to_one'|'queue'|'group'|'webinar'} Flow
 * @typedef {{ key: string, name: string, shortName: string, summary: string, status?: string, plan?: string, flow: Flow,
 *   hostLabel: string, guestLabel: string, pages: string[], admit: boolean, copy: any,
 *   session: { noun: string, nounPlural: string, durationMin: number, capacity: number },
 *   conference?: { toolbar: string[], ui: Record<string, unknown>, config: Record<string, unknown>, meeting_options: string[] },
 *   payment?: { mode: 'booking'|'products', price?: number, currency?: string, label?: string } | null,
 *   products?: { id: string, name: string, description?: string, price: number, currency: string, image?: string }[],
 *   observer?: boolean, whiteLabel?: boolean }} UseCase
 * @typedef {{ version: string, themes: Theme[], useCases: Record<string, UseCase>, conference: any }} Catalog
 * @typedef {{ theme?: string, useCase?: string, appName?: string, apiUrl?: string, apiPort?: number,
 *   brand?: { name?: string, colors?: Partial<Theme['colors']>, texts?: Partial<Theme['texts']>, logo?: string } }} KitConfig
 * @typedef {{ theme: Theme, useCase: UseCase, appName: string }} Kit
 */

function stripEmpty(o) {
  return Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null)));
}

/** The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes. @returns {Theme} */
export function resolveTheme(catalog, config) {
  const key = config.theme || 'clinic';
  if (key === 'my-brand' && config.brand) {
    const base = catalog.themes.find((t) => t.key === 'corporate') ?? catalog.themes[0];
    // Like the kit server: the brand's colours over the corporate palette (a brand may give only primary and accent).
    return {
      ...base, ...config.brand, key: 'my-brand', name: config.brand.name || base.name,
      colors: { ...base.colors, ...stripEmpty(config.brand.colors) },
      texts: { ...base.texts, ...stripEmpty(config.brand.texts) },
    };
  }
  return catalog.themes.find((t) => t.key === key) ?? catalog.themes.find((t) => t.key === 'clinic') ?? catalog.themes[0];
}

/** @returns {UseCase} */
export function resolveUseCase(catalog, config, theme) {
  const key = config.useCase || theme.defaultUseCase || 'telehealth';
  return catalog.useCases[key] ?? catalog.useCases.telehealth;
}

export function resolveAppName(config, theme) {
  return config.appName || (config.theme === 'my-brand' && config.brand?.name) || theme.name;
}

/** @returns {Kit} */
export function resolveKit(catalog, config) {
  const theme = resolveTheme(catalog, config);
  return { theme, useCase: resolveUseCase(catalog, config, theme), appName: resolveAppName(config, theme) };
}

/** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
export function vars(u) {
  return { noun: u.session.noun, nounPlural: u.session.nounPlural, host: u.hostLabel.toLowerCase(), guest: u.guestLabel.toLowerCase() };
}

/** A fill() bound to a use case: fill('Book a {noun}') → 'Book a visit'. */
export function makeFill(u) {
  const base = vars(u);
  return (text, extra = {}) => fillWith(text, { ...base, ...extra });
}

/** Where "Book" leads: the booking screen, or the host screen for kits without public booking. */
export function hasBooking(u) {
  return u.flow === 'queue' || u.pages.includes('book');
}

/** The theme photo: the server's absolute photoUrl, a full URL from a my-brand kit, or `<api>/themes/<key>.jpg`. */
export function photoUrl(theme, apiBase) {
  if (theme.photoUrl && /^https?:\/\//.test(theme.photoUrl)) return theme.photoUrl;
  const photo = theme.photo || '';
  if (!photo) return null;
  if (/^https?:\/\//.test(photo)) return photo;
  return `${String(apiBase).replace(/\/$/, '')}/${photo.replace(/^\//, '')}`;
}

/**
 * The kit as the kit server describes it (GET /api/kit/config: theme, useCase, appName), or null when the answer is
 * not a usable kit (an older or different server). The server's answer wins over the bundled copy.
 * @returns {Kit | null}
 */
export function kitFromServer(config) {
  const theme = config?.theme;
  const useCase = config?.useCase;
  if (!theme?.colors?.primary || !theme.texts || !theme.key || !useCase?.copy || !useCase.flow || !useCase.session) return null;
  return { theme, useCase, appName: config?.appName || theme.name || 'Meet Hour' };
}
