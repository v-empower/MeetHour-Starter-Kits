// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell or take gifts), the theme's two feature sections and "How it works".
(function ($) {
  'use strict';
  const { el, icon } = window.Kit;

  Kit.page((kit) => {
    const t = kit.theme;
    const u = kit.useCase;
    const f = kit.f;
    const photo = /^https?:\/\//.test(t.photo || '') ? t.photo : `/${String(t.photo || '').replace(/^\/+/, '')}`;
    const cta = u.flow === 'queue' || u.pages.indexOf('book') !== -1 ? '/book' : '/host';

    const hero = el('section', { class: 'hero', css: { backgroundImage: `url(${JSON.stringify(photo)})` } },
      el('div', { class: 'wrap' },
        kit.mode === 'demo' ? el('span', { class: 'demo-ribbon' }, '● Demo mode: sample data and a 10-minute test meeting') : null,
        el('div', { class: 'kicker' }, t.texts.title),
        el('h1', null, t.texts.text1),
        el('p', null, t.texts.text2),
        el('div', { class: 'actions' },
          el('a', { class: 'btn', href: cta }, `${f(u.copy.cta)} →`),
          el('a', { class: 'btn secondary', href: '#how' }, 'How it works'))));

    const cards = (items, icons, fallback, muted) => el('div', { class: 'grid3' }, items.map(([title, body], i) => el('article', { class: 'card' },
      el('span', { class: 'ico' }, icon(icons[i] || fallback)),
      el('h3', null, title),
      el('p', { class: muted ? 'muted' : null }, body))));

    const features = el('section', { class: 'section surface' }, el('div', { class: 'wrap' },
      el('h2', null, t.texts.features_title),
      el('p', { class: 'lead' }, t.texts.features_text),
      cards(t.texts.features, t.featureIcons || [], 'check', true)));

    const how = el('section', { class: 'section', id: 'how' }, el('div', { class: 'wrap' },
      el('h2', null, 'How it works'),
      el('p', { class: 'lead' }, u.summary),
      el('div', { class: 'grid3' }, u.copy.steps.map(([title, body], i) => el('article', { class: 'card' },
        el('span', { class: 'step-no' }, String(i + 1)),
        el('h3', null, f(title)),
        el('p', { class: 'muted' }, f(body)))))));

    const band = el('section', { class: 'section band' }, el('div', { class: 'wrap' },
      el('h2', null, t.texts.video_title),
      el('p', { class: 'lead' }, t.texts.video_text),
      cards(t.texts.videofeatures, t.videoFeatureIcons || [], 'video', false),
      el('div', { class: 'cta-row', css: { marginTop: '32px' } },
        el('p', { css: { margin: '0' } }, t.summary),
        el('a', { class: 'btn', href: cta }, f(u.copy.cta)))));

    $('#main').empty().append(hero, kit.sells ? Kit.shop(kit, { compact: false }) : null, features, how, band);
    // Back from "How it works" in the header of another page (/#how): the section exists now.
    if (location.hash === '#how') document.getElementById('how').scrollIntoView();
  });
})(jQuery);
