// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 cells. For each, the home page
// renders the theme's texts, the use case's call to action and features, and GET /api/kit/config answers both.
import { escapeXML } from 'ejs';
import { KitConfigService } from '../src/kit/kit-config.service';
import { createKit, type Kit } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });

it('renders every theme × use case', async () => {
  const config = new KitConfigService();
  const catalog = config.catalog();
  const themes = [...catalog.themes.map((t) => t.key), 'my-brand'];
  const useCases = Object.keys(catalog.useCases);
  expect(themes).toHaveLength(23);
  expect(useCases).toHaveLength(18);
  let checked = 0;
  for (const theme of themes) {
    for (const useCase of useCases) {
      kit.reset({ KIT_THEME: theme, KIT_USE_CASE: useCase, KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9' });
      const what = `${theme} × ${useCase}`;
      const t = config.theme();
      const u = config.useCase();
      const home = await kit.api().get('/');
      expect([what, home.status]).toEqual([what, 200]);
      const html = home.text;
      const has = (text: string) => expect([what, text, html.includes(escapeXML(text))]).toEqual([what, text, true]);
      has(t.texts.text1);
      has(t.texts.video_title);
      has(`${config.fill(u.copy.cta)} →`);
      has(`<title>${config.appName()}</title>`.replace(/^<title>|<\/title>$/g, ''));
      expect([what, html.includes(`/themes/${t.photo.split('/').pop()}`)]).toEqual([what, true]);
      expect([what, html.includes('data-shop')]).toEqual([what, config.products().length > 0]);
      expect([what, html.includes('Video meetings by')]).toEqual([what, !u.whiteLabel]);
      const c = (await kit.api().get('/api/kit/config')).body;
      expect([what, c.theme.key, c.useCase.key]).toEqual([what, theme, useCase]);
      expect([what, c.payments?.mode ?? null]).toEqual([what, u.payment?.mode ?? null]);
      if (theme === 'my-brand') expect([what, c.appName]).toEqual([what, 'Bright Dental']);
      const book = await kit.api().get('/book');
      expect([what, book.status]).toEqual([what, 200]);
      const host = await kit.api().get('/host');
      expect([what, host.status, host.text.includes(escapeXML(config.fill(u.copy.host.title)))]).toEqual([what, 200, true]);
      checked++;
    }
  }
  expect(checked).toBe(414);
}, 120_000);
