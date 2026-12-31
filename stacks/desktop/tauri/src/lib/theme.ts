// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the mobile kits, so the app and the web pages look alike. The window gets them as the web kit's CSS variables
// (--primary, --on-primary ...), which src/styles/kit.css (the web kit's stylesheet) reads.
import type { Theme } from './kit';

type Rgb = [number, number, number];
export type Scheme = 'light' | 'dark';

export function hexToRgb(hex: string): Rgb {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

/** Mix colour a with b; amount 0 = a, 1 = b. */
export function mix(a: string, b: string, amount: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * amount) as Rgb);
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const c = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Darken (towards black) until text on the colour reaches the contrast ratio. */
export function readableOn(color: string, text: string, ratio = 4.5): string {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, text) < ratio; i++) c = mix(c, '#000000', 0.08);
  return c;
}

/** Lighten (towards white) until the colour reaches the contrast ratio on a dark background. */
export function liftOn(color: string, background: string, ratio = 4.5): string {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, background) < ratio; i++) c = mix(c, '#ffffff', 0.1);
  return c;
}

/** rgba() from a hex colour, for overlays. */
export function alpha(hex: string, opacity: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${opacity})`;
}

export interface Tokens {
  // The web kit's CSS variables (--primary, --on-primary ...), camelCased.
  primary: string; primaryHover: string; onPrimary: string; accent: string; brandDark: string; link: string;
  bg: string; surface: string; card: string; text: string; muted: string; border: string;
  bandBg: string; bandText: string; bandMuted: string;
  // What the web kit writes inline with color-mix(): soft tints, the hero kicker, alert and badge colours.
  primarySoft: string; kicker: string;
  danger: string; dangerSurface: string; dangerText: string;
  waitBg: string; waitText: string; waitBorder: string;
  liveBg: string; liveText: string; liveBorder: string;
}

export function tokens(theme: Pick<Theme, 'colors'>): { light: Tokens; dark: Tokens } {
  const { primary, primary_hover, dark, accent } = theme.colors;
  const onPrimary = '#ffffff';
  const button = readableOn(primary, onPrimary, 4.5);
  const badges = {
    waitBg: '#fef3c7', waitText: '#78350f', waitBorder: '#fcd34d',
    liveBg: '#dcfce7', liveText: '#14532d', liveBorder: '#86efac',
    danger: '#dc2626',
  };
  const light: Tokens = {
    primary: button,
    primaryHover: readableOn(primary_hover, onPrimary, 4.5),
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
  const darkTokens: Tokens = {
    ...light,
    // Same as the web; liftOn only steps in for a palette whose light primary would be too dim on the dark card.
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
export function heroGradient(theme: Pick<Theme, 'colors'>): [string, string, string] {
  const { primary, dark } = theme.colors;
  return [readableOn(dark, '#ffffff', 7), mix(dark, primary, 0.55), readableOn(primary, '#ffffff', 4.5)];
}

/** A colour from a server answer, or black when it is not a #rgb / #rrggbb colour (nothing else reaches the CSS). */
export function safeColor(value: unknown): string {
  return typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? value.trim() : '#000000';
}

/** primaryHover → --primary-hover. */
export const cssName = (key: string): string => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** The tokens as the web kit's CSS custom properties: { '--primary': '#0b6e4f', '--on-primary': '#ffffff', ... }. */
export function cssVars(t: Tokens): Record<string, string> {
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [cssName(k), safeColor(v)]));
}

/** The light or dark tokens of a theme, as CSS variables for the window's root element. */
export function themeVars(theme: Pick<Theme, 'colors'>, scheme: Scheme): Record<string, string> {
  return cssVars(tokens(theme)[scheme]);
}
