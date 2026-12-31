import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir, withKitConfig } from './helpers';
import { contrast, mix, readableOn, themeCss, tokens } from '../src/server/theme';
import { appName, catalog, theme, useCase } from '../src/server/kit';
import { loadKitEnv } from '../src/server/env';

const fixture = JSON.parse(readFileSync(join(__dirname, 'fixtures/theme-tokens.json'), 'utf8'));

describe('themes', () => {
  it('reads all 22 dashboard themes and starts with clinic', () => {
    expect(catalog().themes).toHaveLength(22);
    expect(theme().key).toBe('clinic');
  });

  it('computes the same tokens as the other kit stacks (fixture from the Next.js code)', () => {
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

  it('does the colour maths', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast(readableOn('#ffff00', '#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('writes light, system dark and switch dark CSS', () => {
    const css = themeCss(theme());
    expect(css).toContain(':root{--primary:');
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
    expect(css).toContain(':root[data-scheme="dark"]{');
  });

  it('takes KIT_THEME over kit.config.json; unknown keys fall back to clinic', () => {
    process.env['KIT_THEME'] = 'yoga';
    expect(theme().key).toBe('yoga');
    process.env['KIT_THEME'] = 'nope';
    expect(theme().key).toBe('clinic');
  });

  it('takes the use case from KIT_USE_CASE, then kit.config.json, then the theme default', () => {
    process.env['KIT_USE_CASE'] = 'webinar';
    expect(useCase().key).toBe('webinar');
    delete process.env['KIT_USE_CASE'];
    expect(useCase().key).toBe('telehealth');
    withKitConfig({ theme: 'education' });
    expect(useCase().key).toBe('classroom');
  });

  it('builds My brand from the environment over kit.config.json over the corporate theme', () => {
    withKitConfig({ theme: 'my-brand', useCase: 'telehealth', brand: { name: 'Config Co', colors: { primary: '#123456' } } });
    expect(theme().colors.primary).toBe('#123456');
    expect(appName()).toBe('Config Co');
    Object.assign(process.env, { KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#7C3AED', KIT_BRAND_ACCENT: '#F59E0B', KIT_BRAND_LOGO_URL: 'https://example.com/logo.png' });
    const t = theme();
    expect(t.key).toBe('my-brand');
    expect(t.name).toBe('Acme Health');
    expect(t.colors).toMatchObject({ primary: '#7c3aed', primary_hover: '#7c3aed', accent: '#f59e0b' });
    expect(t.colors.dark).toBe('#381a6b');
    expect(t.logo).toBe('https://example.com/logo.png');
    expect(appName()).toBe('Acme Health');
    process.env['KIT_BRAND_LOGO_URL'] = 'http://insecure.example.com/logo.png';
    expect(theme().logo ?? null).toBeNull();
  });

  it('reads the kit folder .env like docker compose does; variables already set win', () => {
    const file = join(tempDir(), '.env');
    writeFileSync(file, 'KIT_THEME=dental\nKIT_USE_CASE=booking\n# comment\nHOST_ACCESS_CODE="quoted code"\n');
    process.env['KIT_USE_CASE'] = 'support';
    loadKitEnv(file);
    expect(process.env['KIT_THEME']).toBe('dental');
    expect(process.env['KIT_USE_CASE']).toBe('support');
    expect(process.env['HOST_ACCESS_CODE']).toBe('quoted code');
    loadKitEnv(join(tempDir(), 'missing.env'));
  });
});
