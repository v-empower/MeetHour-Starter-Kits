// Theme tokens (light and dark) from the dashboard theme palette, inlined as CSS variables by views/layouts/layout.ejs.
// The same colour maths as the other kit stacks (Next.js lib/theme.ts, Laravel app/Support/Theme.php, the mobile
// apps), so web and mobile look alike.

/** @typedef {[number, number, number]} Rgb */
/** @typedef {Record<string, string>} Tokens */

/** @param {string} hex @returns {Rgb} */
function hexToRgb(hex) {
  let h = String(hex ?? '').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** @param {Rgb} rgb */
function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

/** Mix colour a with b; amount 0 = a, 1 = b. */
function mix(/** @type {string} */ a, /** @type {string} */ b, /** @type {number} */ amount) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(/** @type {Rgb} */ ([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * amount)));
}

/** WCAG relative luminance. */
function luminance(/** @type {string} */ hex) {
  const c = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(/** @type {string} */ a, /** @type {string} */ b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Darken (towards black) until text on the colour reaches the contrast ratio. */
function readableOn(/** @type {string} */ color, /** @type {string} */ text, ratio = 4.5) {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, text) < ratio; i++) c = mix(c, '#000000', 0.08);
  return c;
}

/** A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element). */
function safe(/** @type {string} */ color) {
  return /^#[0-9a-f]{3,8}$/i.test(String(color ?? '')) ? String(color) : rgbToHex(hexToRgb(color));
}

/**
 * @param {{ colors: { primary: string, primary_hover: string, dark: string, accent: string } }} theme
 * @returns {{ light: Tokens, dark: Tokens }}
 */
function tokens(theme) {
  const { primary, primary_hover, dark, accent } = theme.colors;
  const onPrimary = '#ffffff';
  const button = readableOn(primary, onPrimary, 4.5);
  /** @type {Tokens} */
  const light = {
    '--primary': button,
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
  /** @type {Tokens} */
  const darkTokens = {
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

/** @param {Tokens} t */
function cssVars(t) {
  return Object.entries(t).map(([k, v]) => `${k}:${v}`).join(';');
}

/**
 * The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme on
 * <html>) over both.
 */
function themeCss(/** @type {Parameters<typeof tokens>[0]} */ theme) {
  const { light, dark } = tokens(theme);
  return `:root{${cssVars(light)};color-scheme:light}
@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${cssVars(dark)};color-scheme:dark}}
:root[data-scheme="dark"]{${cssVars(dark)};color-scheme:dark}`;
}

module.exports = { hexToRgb, rgbToHex, mix, luminance, contrast, readableOn, safe, tokens, cssVars, themeCss };
