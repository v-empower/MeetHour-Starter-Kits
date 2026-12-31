// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 cells. For each, the server renders
// the home page with the theme's texts and photo and the use case's call to action, shop and credits; the booking and
// host pages render; and GET /api/kit/config answers both.
import { expect, it } from 'vitest';
import { appName, catalog, fill, products, theme, useCase } from '../app/.server/kit';
import { call, html, render, useKit } from './helpers';

useKit();

it('renders every theme × use case', async () => {
  const themes = [...catalog().themes.map((t) => t.key), 'my-brand'];
  const useCases = Object.keys(catalog().useCases);
  expect(themes).toHaveLength(23);
  expect(useCases).toHaveLength(18);
  let checked = 0;
  for (const key of themes) {
    for (const uc of useCases) {
      Object.assign(process.env, { KIT_THEME: key, KIT_USE_CASE: uc, KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9' });
      const what = `${key} × ${uc}`;
      const t = theme();
      const u = useCase();
      const home = await render('/');
      expect([what, home.status]).toEqual([what, 200]);
      const has = (text: string) => expect([what, text, home.html.includes(html(text))]).toEqual([what, text, true]);
      has(t.texts.text1);
      has(t.texts.video_title);
      has(`${fill(u.copy.cta)} →`);
      has(appName());
      expect([what, home.html.includes(`/themes/${t.photo.split('/').pop()}`)]).toEqual([what, true]);
      expect([what, home.html.includes('data-shop')]).toEqual([what, products().length > 0]);
      expect([what, home.html.includes('Video meetings by')]).toEqual([what, !u.whiteLabel]);
      const c = (await call('GET', '/api/kit/config')).json;
      expect([what, c.theme.key, c.useCase.key]).toEqual([what, key, uc]);
      expect([what, c.payments?.mode ?? null]).toEqual([what, u.payment?.mode ?? null]);
      if (key === 'my-brand') expect([what, c.appName]).toEqual([what, 'Bright Dental']);
      const book = await render('/book');
      expect([what, book.status, book.html.includes(html(fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)))]).toEqual([what, 200, true]);
      const host = await render('/host');
      expect([what, host.status, host.html.includes(html(fill(u.copy.host.title)))]).toEqual([what, 200, true]);
      checked++;
    }
  }
  expect(checked).toBe(414);
}, 180_000);
