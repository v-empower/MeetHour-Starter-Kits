// Theme tokens (light and dark) from the dashboard theme palette, written as CSS variables by src/routes/+layout.svelte.
// The same colour maths as the other kit stacks (Next.js lib/theme.ts, Laravel app/Support/Theme.php, the mobile apps),
// so web and mobile look alike.
type Rgb = [number, number, number];

export interface ThemeColors { primary: string; primary_hover: string; dark: string; accent: string; on_primary?: string }

export function hexToRgb(hex: string | null | undefined): Rgb {
  let h = String(hex ?? '').replace('#', '').trim();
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

/** A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element). */
export function safe(color: string | null | undefined): string {
  return /^#[0-9a-f]{3,8}$/i.test(String(color ?? '')) ? String(color) : rgbToHex(hexToRgb(color));
}

export type Tokens = Record<string, string>;

export function tokens(theme: { colors: ThemeColors }): { light: Tokens; dark: Tokens } {
  const { primary, primary_hover, dark, accent } = theme.colors;
  const onPrimary = '#ffffff';
  const light: Tokens = {
    '--primary': readableOn(primary, onPrimary, 4.5),
    '--primary-hover': readableOn(primary_hover, onPrimary, 4.5),
    '--on-primary': onPrimary,
    '--accent': safe(accent),
    '--brand-dark': safe(dark),
    '--link': readableOn(primary, '#ffffff', 4.5),
    '--bg': '#ffffff',
    '--surface': mix(primary, '#ffffff', 0.94),
    '--card': '#ffffff',
    '--text': '#0f172a',
    '--muted': '#475569',
    '--border': mix(primary, '#e2e8f0', 0.8),
    '--band-bg': readableOn(dark, '#ffffff', 7),
    '--band-text': '#ffffff',
    '--band-muted': mix(primary, '#ffffff', 0.82),
  };
  const darkBg = mix(dark, '#000000', 0.55);
  const darkTokens: Tokens = {
    ...light,
    '--link': mix(primary, '#ffffff', 0.45),
    '--bg': darkBg,
    '--surface': mix(darkBg, '#ffffff', 0.05),
    '--card': mix(darkBg, '#ffffff', 0.08),
    '--text': '#e5e7eb',
    '--muted': '#a3adbb',
    '--border': mix(darkBg, '#ffffff', 0.16),
    '--band-bg': mix(darkBg, '#ffffff', 0.04),
    '--band-muted': '#cbd5e1',
  };
  return { light, dark: darkTokens };
}

export function cssVars(t: Tokens): string {
  return Object.entries(t).map(([k, v]) => `${k}:${v}`).join(';');
}

/** The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme) over both. */
export function themeCss(theme: { colors: ThemeColors }): string {
  const { light, dark } = tokens(theme);
  const d = cssVars(dark);
  return `:root{${cssVars(light)};color-scheme:light}\n`
    + `@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${d};color-scheme:dark}}\n`
    + `:root[data-scheme="dark"]{${d};color-scheme:dark}`;
}
