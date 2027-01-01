import { describe, expect, it } from 'vitest';
import { render } from '../src/entry-server';
import { kitData } from '../server/html';
import { fillWith } from '../src/lib/fill';
import { setupKit } from './helpers';

setupKit();
const page = (url: string) => render(url, kitData()).replaceAll('<!-- -->', '');

describe('pages render with the theme and the use case texts', () => {
  it.each(['telehealth', 'booking', 'classroom', 'webinar', 'support'])('home and booking page for %s', (key) => {
    process.env.KIT_USE_CASE = key;
    const d = kitData();
    const u = d.useCase;
    const home = page('/');
    expect(home).toContain(`<h1>${d.theme.texts.text1}</h1>`);
    expect(home).toContain(d.theme.texts.features_title);
    expect(home).toContain(d.theme.texts.video_title);
    expect(home).toContain('How it works');
    expect(home).toContain('Demo mode: sample data and a 10-minute test meeting');
    expect(home).toContain('class="feather feather-');
    expect(home).toContain(`>${fillWith(u.copy.cta, d.vars)} →</a>`);
    expect(home).toContain(`href="/host">${u.hostLabel}</a>`);
    const book = page('/book');
    expect(book).toContain(`<h1>${fillWith(u.flow === 'queue' ? u.copy.cta : u.copy.book.title, d.vars)}</h1>`);
    expect(book).toContain(`>${fillWith(u.copy.book.submit, d.vars)}</button>`);
  });

  it('header links follow the use case; the waiting room, visit and host pages start loading', () => {
    expect(page('/')).toContain('href="/book">Book a video visit</a>');
    expect(page('/visit/b_1/waiting?t=x')).toContain('<p class="muted">Loading…</p>');
    expect(page('/visit/b_1?t=x')).toContain('Getting your visit ready…');
    expect(page('/host?tab=settings')).toContain('<p class="muted">Loading…</p>');
    expect(page('/host/session/s_1')).toContain('Starting…');
    expect(page('/nowhere')).toContain('This page could not be found');
  });

  it('live shopping shows the shop on the home page; white-label kits drop the Meet Hour credit', () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const shop = page('/');
    expect(shop).toContain('<section class="section" id="shop">'); // the products load in the browser
    expect(shop).toContain('Video meetings by');
    process.env.KIT_USE_CASE = 'white-label';
    const wl = page('/');
    expect(wl).not.toContain('Video meetings by');
    expect(wl).toContain('<span>Photo: Unsplash</span>');
    expect(wl).not.toContain('id="shop"');
  });

  it('follows the theme (photo, name, texts)', () => {
    for (const key of ['education', 'events', 'fitness', 'legal']) {
      process.env.KIT_THEME = key;
      const d = kitData();
      const home = page('/');
      expect(home).toContain(`url(/themes/${key}.jpg)`);
      expect(home).toContain(`<span class="brand-name">${d.appName}</span>`);
      expect(home).toContain(d.theme.texts.text1.replace(/'/g, '&#x27;'));
    }
  });
});
