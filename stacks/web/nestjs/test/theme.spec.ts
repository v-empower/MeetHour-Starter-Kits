// Theme tokens: the same colours as every other stack (fixtures/theme-tokens.json, from the Laravel stack), My brand
// from .env over kit.config.json, and the theme resolved by the server.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KitConfigService, mixDark } from '../src/kit/kit-config.service';
import { themeCss, tokens } from '../src/kit/theme';
import { createKit, type Kit } from './helpers';

const fixture = JSON.parse(readFileSync(join(__dirname, 'fixtures/theme-tokens.json'), 'utf8'));
let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset());

it('every dashboard theme gives the same light and dark tokens as the other stacks', () => {
  const config = new KitConfigService();
  const themes = config.catalog().themes;
  expect(themes).toHaveLength(22);
  for (const t of themes) expect([t.key, tokens(t)]).toEqual([t.key, fixture[t.key]]);
});

it('the page CSS follows the system scheme and the switch', () => {
  const css = themeCss(new KitConfigService().theme());
  expect(css).toContain(':root{--primary:');
  expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){');
  expect(css).toContain(':root[data-scheme="dark"]{');
});

it('KIT_THEME picks the theme; an unknown key falls back to clinic', async () => {
  process.env.KIT_THEME = 'yoga';
  expect((await kit.api().get('/api/kit/health')).body.theme).toBe('yoga');
  process.env.KIT_THEME = 'nope';
  expect((await kit.api().get('/api/kit/config')).body.theme.key).toBe('clinic');
});

it('My brand: KIT_BRAND_* over kit.config.json brand over the corporate theme', async () => {
  kit.kitConfig({ theme: 'my-brand', brand: { name: 'Config Brand', colors: { primary: '#123456' }, texts: { text1: 'Our own words', title: '' } } });
  process.env.KIT_THEME = '';
  let c = (await kit.api().get('/api/kit/config').expect(200)).body;
  expect(c.theme).toMatchObject({ key: 'my-brand', name: 'Config Brand' });
  expect(c.theme.colors.primary).toBe('#123456');
  expect(c.theme.texts.text1).toBe('Our own words');
  expect(c.theme.texts.title).toBeTruthy(); // empty brand texts keep the corporate ones
  expect(c.appName).toBe('Config Brand');
  expect(c.brand).toMatchObject({ name: 'Config Brand', colors: { primary: '#123456' } });
  Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1F6FEB', KIT_BRAND_ACCENT: '#f59e0b' });
  c = (await kit.api().get('/api/kit/config').expect(200)).body;
  expect(c.appName).toBe('Acme Health');
  expect(c.theme.colors).toEqual({ primary: '#1f6feb', primary_hover: '#1f6feb', dark: mixDark('#1f6feb'), accent: '#f59e0b', on_primary: '#ffffff' });
  expect(mixDark('#1f6feb')).toBe('#0e326a');
  const home = await kit.api().get('/').expect(200);
  expect(home.text).toContain('<title>Acme Health</title>');
  expect(c.theme.photoUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/themes\/corporate\.jpg$/);
});

it('the config answer: absolute photoUrl (KIT_PUBLIC_URL when set), conference domain, demo host code hint', async () => {
  process.env.KIT_PUBLIC_URL = 'https://kit.example.com/';
  const c = (await kit.api().get('/api/kit/config').expect(200)).body;
  expect(c.theme.photoUrl).toBe('https://kit.example.com/themes/clinic.jpg');
  expect(c).toMatchObject({ mode: 'demo', conference: { domain: 'meethour.io' }, hostCodeHint: 'demo', brand: null, payments: null, timezone: 'UTC' });
  expect(c.useCase.key).toBe('telehealth');
});
