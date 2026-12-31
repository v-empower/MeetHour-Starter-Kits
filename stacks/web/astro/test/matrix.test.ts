// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 cells. For each, the pages render
// with Astro's container API (home with the theme's texts, photo, the use case's call to action and features; booking;
// host dashboard) and GET /api/kit/config answers both.
import { expect, it } from 'vitest';
import Book from '../src/pages/book.astro';
import Host from '../src/pages/host/index.astro';
import Home from '../src/pages/index.astro';
import { appName, catalog, fill, products, theme, useCase } from '../src/lib/server/kit';
import { api, escapeHtml, pageData, render, reset, useKit } from './helpers';

useKit();

it('renders every theme × use case', async () => {
  const themes = [...catalog().themes.map((t) => t.key), 'my-brand'];
  const useCases = Object.keys(catalog().useCases);
  expect(themes).toHaveLength(23);
  expect(useCases).toHaveLength(18);
  let checked = 0;
  for (const key of themes) {
    for (const uc of useCases) {
      reset({ KIT_THEME: key, KIT_USE_CASE: uc, KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9' });
      const cell = `${key} × ${uc}`;
      const t = theme();
      const u = useCase();
      const home = await render(Home);
      expect([cell, home.status]).toEqual([cell, 200]);
      const has = (html: string, text: string) => expect([cell, text, html.includes(escapeHtml(text))]).toEqual([cell, text, true]);
      has(home.html, t.texts.text1);
      has(home.html, t.texts.video_title);
      has(home.html, `${fill(u.copy.cta)} →`);
      expect([cell, home.html.includes(`<title>${escapeHtml(appName())}</title>`)]).toEqual([cell, true]);
      expect([cell, home.html.includes(`url(/${t.photo})`)]).toEqual([cell, true]);
      expect([cell, home.html.includes('data-shop')]).toEqual([cell, products().length > 0]);
      expect([cell, home.html.includes('Video meetings by')]).toEqual([cell, !u.whiteLabel]);
      const c = (await api('GET', '/api/kit/config')).json;
      expect([cell, c.theme.key, c.useCase.key]).toEqual([cell, key, uc]);
      expect([cell, c.payments?.mode ?? null]).toEqual([cell, u.payment?.mode ?? null]);
      if (key === 'my-brand') expect([cell, c.appName]).toEqual([cell, 'Bright Dental']);
      const book = await render(Book, '/book');
      expect([cell, book.status, pageData(book.html).flow]).toEqual([cell, 200, u.flow]);
      const host = await render(Host, '/host');
      expect([cell, host.status, pageData(host.html).title]).toEqual([cell, 200, fill(u.copy.host.title)]);
      checked++;
    }
  }
  expect(checked).toBe(414);
}, 180_000);
