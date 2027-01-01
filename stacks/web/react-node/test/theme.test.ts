import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrast, tokens } from '../server/lib/theme';
import { appName, catalog, theme } from '../server/lib/kit';
import { themeCss } from '../server/html';
import { setupKit, useKitConfig } from './helpers';

setupKit();
// Tokens for all 22 themes, computed by the Next.js kit (the same file as stacks/web/laravel/tests/fixtures).
const fixture = JSON.parse(readFileSync(new URL('./fixtures/theme-tokens.json', import.meta.url), 'utf8'));

describe('themes', () => {
  it('reads all 22 dashboard themes', () => {
    expect(catalog().themes).toHaveLength(22);
    expect(theme().key).toBe('clinic');
    process.env.KIT_THEME = 'events';
    expect(theme().key).toBe('events');
    expect(appName()).toBe(theme().name);
  });

  it('computes the same light and dark tokens as the Next.js kit for every theme', () => {
    expect(Object.keys(fixture)).toHaveLength(22);
    for (const t of catalog().themes) expect(tokens(t), t.key).toEqual(fixture[t.key]);
  });

  it('keeps buttons and text readable in every theme, light and dark', () => {
    for (const t of catalog().themes) {
      const { light, dark } = tokens(t);
      expect(contrast(light['--primary'], light['--on-primary']), t.key).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light['--text'], light['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(dark['--text'], dark['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(light['--band-text'], light['--band-bg']), t.key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('writes the tokens as light, system dark and switch-chosen dark CSS', () => {
    const css = themeCss();
    const { light, dark } = tokens(theme());
    expect(css).toContain(`:root{--primary:${light['--primary']};`);
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
    expect(css).toContain(`:root[data-scheme="dark"]{--primary:${dark['--primary']};`);
    expect(css).toContain(`--bg:${dark['--bg']}`);
  });

  it('builds "My brand" from KIT_BRAND_* over kit.config.json over the corporate theme', () => {
    useKitConfig({ theme: 'my-brand', brand: { name: 'Acme Care', colors: { primary: '#123456' } } });
    expect(theme().name).toBe('Acme Care');
    expect(theme().colors.primary).toBe('#123456');
    expect(appName()).toBe('Acme Care');
    process.env.KIT_BRAND_NAME = 'Northwind';
    process.env.KIT_BRAND_PRIMARY = '#AA3300';
    process.env.KIT_BRAND_LOGO_URL = 'http://insecure.example/logo.png';
    expect(theme().name).toBe('Northwind');
    expect(theme().colors.primary).toBe('#aa3300');
    expect(theme().colors.dark).toBe('#4d1700');
    expect(theme().logo ?? null).toBeNull(); // only https logos
    expect(theme().texts.text1).toBe(catalog().themes.find((t) => t.key === 'corporate')!.texts.text1);
  });
});
