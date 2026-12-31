import { describe, expect, it } from 'vitest';
import { catalog } from '../src/lib/kit';
import { contrast, heroGradient, hexToRgb, liftOn, mix, readableOn, rgbToHex, tokens, type Tokens } from '../src/lib/theme';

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
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });
  it('darkens until text is readable, lightens until it stands out on dark', () => {
    expect(contrast(readableOn('#fde047', '#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(liftOn('#1e3a8a', '#0b1020'), '#0b1020')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('theme tokens for all 22 dashboard themes', () => {
  it('has the 22 themes', () => {
    expect(catalog.themes).toHaveLength(22);
  });

  const pairs: [string, keyof Tokens, keyof Tokens, number][] = [
    ['button text', 'onPrimary', 'primary', 4.5],
    ['button text (pressed)', 'onPrimary', 'primaryHover', 4.5],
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

  for (const scheme of ['light', 'dark'] as const) {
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

  it('dark mode has a dark background and light text', () => {
    for (const t of catalog.themes) {
      const { light, dark } = tokens(t);
      expect(light.bg).toBe('#ffffff');
      expect(contrast(dark.bg, '#000000')).toBeLessThan(2.5);
      expect(dark.primary).toBe(light.primary);
    }
  });

  it('gives the banner a readable fallback gradient', () => {
    for (const t of catalog.themes) {
      const [from, , to] = heroGradient(t);
      expect(contrast('#ffffff', from)).toBeGreaterThanOrEqual(7);
      expect(contrast('#ffffff', to)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
