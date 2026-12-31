// Theme tokens: the same colours as every other stack (fixtures/theme-tokens.json, from the Laravel stack), readable
// buttons and text in light and dark, and the theme the server resolves (KIT_THEME, My brand).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, theme } from '../app/.server/kit';
import { contrast, tokens } from '../app/.server/theme';
import { frame } from '../app/.server/pages';
import { call, useKit } from './helpers';

const fixture = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/theme-tokens.json'), 'utf8'));

useKit();

describe('themes', () => {
  it('every dashboard theme gives the same light and dark tokens as the other stacks', () => {
    expect(catalog().themes).toHaveLength(22);
    for (const t of catalog().themes) expect([t.key, tokens(t)]).toEqual([t.key, fixture[t.key]]);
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

  it('the page CSS follows the system scheme and the switch', () => {
    const css = frame().themeCss;
    expect(css).toContain(':root{--primary:');
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
    expect(css).toContain(':root[data-scheme="dark"]{');
  });

  it('KIT_THEME picks the theme; an unknown key falls back to clinic', async () => {
    process.env.KIT_THEME = 'yoga';
    expect((await call('GET', '/api/kit/health')).json.theme).toBe('yoga');
    process.env.KIT_THEME = 'nope';
    expect(theme().key).toBe('clinic');
  });

  it('My brand: KIT_BRAND_* over the corporate theme', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1F6FEB', KIT_BRAND_ACCENT: '#f59e0b', KIT_BRAND_LOGO_URL: 'http://not-https.example/logo.png' });
    const c = (await call('GET', '/api/kit/config')).json;
    expect(c.appName).toBe('Acme Health');
    expect(c.theme.colors).toEqual({ primary: '#1f6feb', primary_hover: '#1f6feb', dark: '#0e326a', accent: '#f59e0b', on_primary: '#ffffff' });
    expect(c.theme.logo).toBeNull(); // only https:// logos
    expect(c.theme.photoUrl).toBe('http://localhost:3000/themes/corporate.jpg');
    process.env.KIT_PUBLIC_URL = 'https://kit.example.com/';
    expect((await call('GET', '/api/kit/config')).json.theme.photoUrl).toBe('https://kit.example.com/themes/corporate.jpg');
  });
});
