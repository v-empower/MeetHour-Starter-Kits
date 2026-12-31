// Theme tokens (src/shared/theme.js): the web kit's colour maths, readable text in light and dark for all 22 themes,
// and the CSS the window writes (the web kit's variable names, light / system dark / switch dark).
import { describe, expect, it } from 'vitest';
import { catalog } from './catalog.js';
import { contrast, cssVars, heroGradient, hexToRgb, liftOn, mix, readableOn, rgbToHex, safeColor, themeCss, tokens } from '../src/shared/theme.js';

describe('colour maths (same as the web kit)', () => {
  it('reads and writes hex colours', () => {
    expect(hexToRgb('#0f766e')).toEqual([15, 118, 110]);
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('nope')).toEqual([0, 0, 0]);
    expect(rgbToHex([15, 118, 110])).toBe('#0f766e');
    expect(rgbToHex([300, -4, 127.6])).toBe('#ff0080');
  });
  it('mixes and measures contrast like WCAG', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
  });
  it('darkens until text is readable, lightens until it stands out on dark', () => {
    expect(contrast(readableOn('#fde047', '#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(liftOn('#1e3a8a', '#0b1020'), '#0b1020')).toBeGreaterThanOrEqual(4.5);
  });
  it('never writes anything but a colour into the stylesheet', () => {
    expect(safeColor('#AbC')).toBe('#AbC');
    expect(safeColor('red;} body{display:none')).toMatch(/^#[0-9a-f]{6}$/);
    const css = themeCss({ colors: { primary: 'x;}</style><script>', primary_hover: '#111', dark: '#222', accent: '#333' } });
    expect(css).not.toMatch(/<|script|;}/);
  });
});

describe('theme tokens for all 22 dashboard themes', () => {
  const pairs = [
    ['button text', 'onPrimary', 'primary', 4.5],
    ['button text (hover)', 'onPrimary', 'primaryHover', 4.5],
    ['body text', 'text', 'bg', 7],
    ['body text on cards', 'text', 'card', 7],
    ['muted text', 'muted', 'bg', 4.5],
    ['muted text on cards', 'muted', 'card', 4.5],
    ['muted text on the surface band', 'muted', 'surface', 4.5],
    ['links', 'link', 'card', 4.5],
    ['links on soft tints (icons)', 'link', 'primarySoft', 3],
    ['band text', 'bandText', 'bandBg', 4.5],
    ['band muted text', 'bandMuted', 'bandBg', 4.5],
    ['error text', 'dangerText', 'dangerSurface', 4.5],
    ['waiting badge', 'waitText', 'waitBg', 4.5],
    ['live badge', 'liveText', 'liveBg', 4.5],
  ];
  it('has the 22 themes', () => expect(catalog.themes).toHaveLength(22));
  for (const scheme of ['light', 'dark']) {
    for (const t of catalog.themes) {
      it(`${t.key} (${scheme}) keeps every text readable`, () => {
        const tk = tokens(t)[scheme];
        for (const [what, fg, bg, ratio] of pairs) {
          const value = contrast(tk[fg], tk[bg]);
          if (value < ratio) throw new Error(`${t.key} ${scheme}: ${what} ${tk[fg]} on ${tk[bg]} is ${value.toFixed(2)}:1, needs ${ratio}:1`);
        }
      });
    }
  }
  it('dark mode has a dark background and light text; the banner fallback is readable', () => {
    for (const t of catalog.themes) {
      const { light, dark } = tokens(t);
      expect(light.bg).toBe('#ffffff');
      expect(contrast(dark.bg, '#000000')).toBeLessThan(2.5);
      const [from, , to] = heroGradient(t);
      expect(contrast('#ffffff', from)).toBeGreaterThanOrEqual(7);
      expect(contrast('#ffffff', to)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the window stylesheet', () => {
  it('writes the web kit variables for light, system dark and the dark switch', () => {
    const clinic = catalog.themes.find((t) => t.key === 'clinic');
    const { light, dark } = tokens(clinic);
    const css = themeCss(clinic);
    expect(cssVars(light)).toContain(`--primary:${light.primary}`);
    expect(cssVars(light)).toContain(`--primary-hover:${light.primaryHover}`);
    expect(cssVars(light)).toContain(`--on-primary:${light.onPrimary}`);
    expect(cssVars(light)).toContain(`--band-bg:${light.bandBg}`);
    expect(css).toContain(`:root{--primary:${light.primary}`);
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
    expect(css).toContain(`:root[data-scheme="dark"]{${cssVars(dark)};color-scheme:dark}`);
  });
});
