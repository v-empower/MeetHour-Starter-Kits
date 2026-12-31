const { afterEach, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { appName, catalog, mixDark, theme, useCase } = require('../api/lib/kit');
const { contrast, hexToRgb, mix, readableOn, safe, themeCss, tokens } = require('../api/lib/theme');
const { loadEnvFile, parseEnv } = require('../api/lib/env');
const { cleanup, setup, writeKitConfig } = require('./helpers');

beforeEach(setup);
afterEach(cleanup);

describe('themes', () => {
  it('reads all 22 dashboard themes', () => {
    assert.equal(catalog().themes.length, 22);
    assert.equal(theme().key, 'clinic');
  });

  it('computes the same tokens as the other kit stacks for every theme', () => {
    // fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes (the same file as Laravel's).
    const expected = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'theme-tokens.json'), 'utf8'));
    for (const t of catalog().themes) assert.deepStrictEqual(tokens(t), expected[t.key], t.key);
  });

  it('keeps buttons, links and text readable in every theme, light and dark', () => {
    for (const t of catalog().themes) {
      const { light, dark } = tokens(t);
      assert.ok(contrast(light['--primary'], light['--on-primary']) >= 4.5, t.key);
      assert.ok(contrast(light['--text'], light['--bg']) >= 7, t.key);
      assert.ok(contrast(dark['--text'], dark['--bg']) >= 7, t.key);
      assert.ok(contrast(light['--band-text'], light['--band-bg']) >= 4.5, t.key);
      assert.ok(contrast(light['--link'], light['--bg']) >= 4.5, t.key);
    }
  });

  it('does the colour maths like lib/theme.ts', () => {
    assert.deepEqual(hexToRgb('#f80'), [255, 136, 0]);
    assert.deepEqual(hexToRgb('nothing'), [0, 0, 0]);
    assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
    assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.001);
    assert.ok(contrast(readableOn('#ffcc00', '#ffffff'), '#ffffff') >= 4.5);
    assert.equal(safe('red;}</style>'), '#000000');
    assert.equal(mixDark('#7c3aed'), '#381a6b');
  });

  it('writes light, system dark and switch dark rules', () => {
    const { light, dark } = tokens(theme());
    const css = themeCss(theme());
    assert.ok(css.startsWith(`:root{--primary:${light['--primary']}`));
    assert.ok(css.includes(`@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){--primary:`));
    assert.ok(css.includes(`:root[data-scheme="dark"]{--primary:`));
    assert.ok(css.includes(`--bg:${dark['--bg']}`));
  });

  it('takes KIT_THEME over kit.config.json, and unknown keys fall back to clinic', () => {
    process.env.KIT_THEME = 'legal';
    assert.equal(theme().key, 'legal');
    process.env.KIT_THEME = 'no-such-theme';
    assert.equal(theme().key, 'clinic');
  });

  it('takes the use case from KIT_USE_CASE, then kit.config.json, then the theme default', () => {
    writeKitConfig({ theme: 'education' });
    assert.equal(useCase().key, 'classroom');
    writeKitConfig({ theme: 'education', useCase: 'webinar' });
    assert.equal(useCase().key, 'webinar');
    process.env.KIT_USE_CASE = 'booking';
    assert.equal(useCase().key, 'booking');
    process.env.KIT_USE_CASE = 'constructor';
    assert.equal(useCase().key, 'telehealth');
  });

  it('has all 18 use cases with their 1.1 texts', () => {
    const cases = Object.values(catalog().useCases);
    assert.equal(cases.length, 18);
    for (const u of cases) for (const k of ['pay', 'shop', 'observer', 'plan']) assert.ok(u.copy[k], `${u.key} copy.${k}`);
  });
});

describe('my brand', () => {
  it('uses the kit.config.json brand over the corporate theme', () => {
    writeKitConfig({ theme: 'my-brand', useCase: 'telehealth', brand: { name: 'Acme Care', logo: 'https://example.com/logo.png', colors: { primary: '#7c3aed' }, texts: { text1: 'Care from home', text2: '' } } });
    const t = theme();
    assert.equal(t.key, 'my-brand');
    assert.equal(t.colors.primary, '#7c3aed');
    assert.ok(t.colors.dark);
    assert.equal(t.texts.text1, 'Care from home');
    assert.notEqual(t.texts.text2, '');
    assert.equal(appName(), 'Acme Care');
  });

  it('uses KIT_BRAND_* from the environment over the corporate theme', () => {
    process.env.KIT_THEME = 'my-brand';
    Object.assign(process.env, { KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: ' #0EA5E9 ', KIT_BRAND_ACCENT: '#f59e0b', KIT_BRAND_LOGO_URL: 'https://example.com/bright.svg' });
    const corporate = /** @type {any} */ (catalog().themes.find((x) => x.key === 'corporate'));
    const t = theme();
    assert.equal(t.name, 'Bright Dental');
    assert.equal(appName(), 'Bright Dental');
    // dark = primary x 0.45 per channel: 0e a5 e9 -> 06 4a 69
    assert.deepEqual(t.colors, { primary: '#0ea5e9', primary_hover: '#0ea5e9', dark: '#064a69', accent: '#f59e0b', on_primary: '#ffffff' });
    assert.equal(t.logo, 'https://example.com/bright.svg');
    assert.deepEqual(t.texts, corporate.texts);
    assert.equal(t.photo, corporate.photo);
    assert.ok(contrast(tokens(t).light['--primary'], '#ffffff') >= 4.5);
  });

  it('only takes six-digit hex colours and https logos from the environment', () => {
    writeKitConfig({ theme: 'my-brand', brand: { name: 'Config Co', logo: 'https://example.com/config.png', colors: { primary: '#111827', accent: '#22c55e', dark: '#030712' } } });
    Object.assign(process.env, { KIT_BRAND_PRIMARY: '#abc', KIT_BRAND_ACCENT: '#7c3aed', KIT_BRAND_LOGO_URL: 'http://insecure.example.com/l.png' });
    const t = theme();
    assert.equal(t.name, 'Config Co');
    assert.equal(t.colors.primary, '#111827');
    assert.equal(t.colors.dark, '#030712');
    assert.equal(t.colors.accent, '#7c3aed');
    assert.equal(t.logo, 'https://example.com/config.png');
  });
});

describe('the kit folder .env', () => {
  it('is read the way docker compose reads it', () => {
    const parsed = parseEnv(['# The look', 'KIT_THEME=my-brand', 'KIT_BRAND_NAME=Bright Dental', 'KIT_BRAND_PRIMARY=#0ea5e9', 'KIT_BRAND_ACCENT="#f59e0b"',
      "KIT_BRAND_LOGO_URL='https://example.com/l.svg'", 'KIT_USE_CASE=', 'HOST_ACCESS_CODE=abc # the host code', 'export KIT_TIMEZONE=Europe/Berlin',
      'not a setting', '  ', 'KIT_JOIN_EARLY_MINUTES = 15'].join('\n'));
    assert.deepEqual(parsed, {
      KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b', KIT_BRAND_LOGO_URL: 'https://example.com/l.svg',
      KIT_USE_CASE: '', HOST_ACCESS_CODE: 'abc', KIT_TIMEZONE: 'Europe/Berlin', KIT_JOIN_EARLY_MINUTES: '15',
    });
  });

  it('never overrides what is set already', () => {
    const file = join(tmpdir(), `kit-env-${process.pid}`);
    writeFileSync(file, 'KIT_TEST_ONLY_VALUE=from the kit folder\nPATH=/not/this\n');
    loadEnvFile(file);
    assert.equal(process.env.KIT_TEST_ONLY_VALUE, 'from the kit folder');
    assert.notEqual(process.env.PATH, '/not/this');
    delete process.env.KIT_TEST_ONLY_VALUE;
  });
});
