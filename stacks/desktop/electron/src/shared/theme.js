// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the mobile kits, so the app and the web pages look alike. The window writes them as the web kit's CSS variables
// (--primary, --on-primary ...: themeCss() below), which src/renderer/kit.css (the web kit's stylesheet) reads.

/** @typedef {[number, number, number]} Rgb */
/** @typedef {'light' | 'dark'} Scheme */

export function hexToRgb(hex) {
  let h = String(hex ?? '').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

/** Mix colour a with b; amount 0 = a, 1 = b. */
export function mix(a, b, amount) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * amount));
}

/** WCAG relative luminance. */
export function luminance(hex) {
  const c = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Darken (towards black) until text on the colour reaches the contrast ratio. */
export function readableOn(color, text, ratio = 4.5) {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, text) < ratio; i++) c = mix(c, '#000000', 0.08);
  return c;
}

/** Lighten (towards white) until the colour reaches the contrast ratio on a dark background. */
export function liftOn(color, background, ratio = 4.5) {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, background) < ratio; i++) c = mix(c, '#ffffff', 0.1);
  return c;
}

/** A colour safe to write into a stylesheet: a hex colour as given, anything else normalised to one. */
export function safeColor(color) {
  return /^#[0-9a-f]{3,8}$/i.test(String(color ?? '')) ? String(color) : rgbToHex(hexToRgb(color));
}

/**
 * @typedef {{ primary: string, primaryHover: string, onPrimary: string, accent: string, brandDark: string, link: string,
 *   bg: string, surface: string, card: string, text: string, muted: string, border: string,
 *   bandBg: string, bandText: string, bandMuted: string, primarySoft: string, kicker: string,
 *   danger: string, dangerSurface: string, dangerText: string, waitBg: string, waitText: string, waitBorder: string,
 *   liveBg: string, liveText: string, liveBorder: string }} Tokens
 */

/** @returns {{ light: Tokens, dark: Tokens }} */
export function tokens(theme) {
  const primary = safeColor(theme.colors.primary);
  const primaryHover = safeColor(theme.colors.primary_hover || theme.colors.primary);
  const dark = safeColor(theme.colors.dark || theme.colors.primary);
  const accent = safeColor(theme.colors.accent || theme.colors.primary);
  const onPrimary = '#ffffff';
  const button = readableOn(primary, onPrimary, 4.5);
  const badges = {
    waitBg: '#fef3c7', waitText: '#78350f', waitBorder: '#fcd34d',
    liveBg: '#dcfce7', liveText: '#14532d', liveBorder: '#86efac',
    danger: '#dc2626',
  };
  /** @type {Tokens} */
  const light = {
    primary: button,
    primaryHover: readableOn(primaryHover, onPrimary, 4.5),
    onPrimary,
    accent,
    brandDark: dark,
    link: readableOn(primary, '#ffffff', 4.5),
    bg: '#ffffff',
    surface: mix(primary, '#ffffff', 0.94),
    card: '#ffffff',
    text: '#0f172a',
    muted: '#475569',
    border: mix(primary, '#e2e8f0', 0.8),
    bandBg: readableOn(dark, '#ffffff', 7),
    bandText: '#ffffff',
    bandMuted: mix(primary, '#ffffff', 0.82),
    primarySoft: mix('#ffffff', button, 0.12),
    kicker: mix('#ffffff', accent, 0.7),
    dangerSurface: mix('#ffffff', badges.danger, 0.1),
    dangerText: '#991b1b',
    ...badges,
  };
  const darkBg = mix(dark, '#000000', 0.55);
  const darkCard = mix(darkBg, '#ffffff', 0.08);
  /** @type {Tokens} */
  const darkTokens = {
    ...light,
    // liftOn only steps in for a palette whose light primary would be too dim on the dark card.
    link: liftOn(mix(primary, '#ffffff', 0.45), darkCard, 4.5),
    bg: darkBg,
    surface: mix(darkBg, '#ffffff', 0.05),
    card: darkCard,
    text: '#e5e7eb',
    muted: '#a3adbb',
    border: mix(darkBg, '#ffffff', 0.16),
    bandBg: mix(darkBg, '#ffffff', 0.04),
    bandMuted: '#cbd5e1',
    primarySoft: mix(darkCard, button, 0.25),
    dangerSurface: mix(darkCard, badges.danger, 0.18),
    dangerText: '#fecaca',
  };
  return { light, dark: darkTokens };
}

/** The hero's fallback when the theme photo cannot load: the theme's dark colour into its primary. */
export function heroGradient(theme) {
  const primary = safeColor(theme.colors.primary);
  const dark = safeColor(theme.colors.dark || theme.colors.primary);
  return [readableOn(dark, '#ffffff', 7), mix(dark, primary, 0.55), readableOn(primary, '#ffffff', 4.5)];
}

/** primaryHover → --primary-hover. */
const cssName = (key) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** The tokens as CSS custom properties: "--primary:#0b6e4f;--on-primary:#ffffff;...". */
export function cssVars(t) {
  return Object.entries(t).map(([k, v]) => `${cssName(k)}:${safeColor(v)}`).join(';');
}

/**
 * The window's colour rules, like the web kit's layout: light by default, dark with the system setting, and the
 * switch's choice (data-scheme on <html>) over both.
 */
export function themeCss(theme) {
  const { light, dark } = tokens(theme);
  const l = cssVars(light);
  const d = cssVars(dark);
  return `:root{${l};color-scheme:light}\n`
    + `@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${d};color-scheme:dark}}\n`
    + `:root[data-scheme="dark"]{${d};color-scheme:dark}`;
}
