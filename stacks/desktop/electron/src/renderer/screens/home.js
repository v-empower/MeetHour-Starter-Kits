// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, this
// computer's recent bookings, the shop (live shopping, fundraising), the theme's two feature sections and "How it
// works" (the web kit's home page).
import { formatTime } from '../../shared/fill.js';
import { photoUrl } from '../../shared/kit.js';
import { heroGradient } from '../../shared/theme.js';
import { homeModel } from '../../shared/screens.js';
import { api } from '../bridge.js';
import { refreshServer, state } from '../state.js';
import { alertBox, button, card, h, icon, mount } from '../dom.js';
import { serverUnreachable } from '../problems.js';
import { shopPanel } from './shop.js';

export function homeScreen(view, ctx) {
  const kit = state.kit;
  const m = homeModel(kit, state.payments);
  const photo = photoUrl(kit.theme, state.settings.apiBase);
  const [g1, g2, g3] = heroGradient(kit.theme);
  const how = h('section', { class: 'section', id: 'how', 'data-testid': 'how' });

  const hero = h('section', {
    class: 'hero', 'data-testid': 'hero',
    style: { backgroundImage: `${photo ? `url("${photo.replace(/"/g, '%22')}"), ` : ''}linear-gradient(120deg, ${g1}, ${g2} 55%, ${g3})` },
  }, h('div', { class: 'wrap' },
    state.mode === 'demo' ? h('div', { class: 'demo-ribbon', 'data-testid': 'demo-ribbon' }, h('span', { class: 'dot' }), 'Demo mode: sample data and a 10-minute test meeting') : null,
    h('div', { class: 'kicker' }, m.kicker),
    h('h1', { 'data-testid': 'hero-title' }, m.title),
    h('p', null, m.lead),
    h('div', { class: 'actions' },
      button(m.cta, () => ctx.go(m.ctaTarget), { iconRight: 'arrow-right', testId: 'cta' }),
      button('How it works', () => how.scrollIntoView({ behavior: 'smooth' }), { variant: 'secondary' }))));

  const notices = h('div', { class: 'wrap home-notices' });
  const saved = h('div');
  const drawNotices = () => mount(notices,
    state.server === 'unreachable' ? serverUnreachable(state.serverError, () => refreshServer(), ctx.go) : null,
    state.server === 'error' && state.serverError ? alertBox(state.serverError.message, 'error') : null,
    saved);

  // The shop's order form starts with the name and e-mail of the latest booking on this computer.
  const shop = m.shop ? shopPanel(ctx, { prefill: null }) : null;

  // Recent bookings on this computer (ended more than an hour ago: no longer listed).
  let buyer = null;
  api.savedBookings().then((list) => {
    if (!ctx.alive()) return;
    const recent = list.filter((b) => Date.parse(b.startsAt) + b.durationMin * 60_000 > Date.now() - 60 * 60_000);
    buyer = list.find((b) => b.name || b.email) ?? null;
    if (shop) shop.prefill(buyer);
    if (!recent.length) return;
    mount(saved, card({ 'data-testid': 'saved-bookings' },
      h('h2', null, `Your ${kit.useCase.session.nounPlural}`),
      h('div', { class: 'list' }, recent.map((b) => h('a', { class: 'row saved-row', href: `#/waiting/${encodeURIComponent(b.id)}` },
        h('div', { class: 'who' }, h('strong', null, b.title), h('span', { class: 'muted' }, formatTime(b.startsAt))),
        icon('chevron-right', 20))))));
  }, () => undefined);
  drawNotices();

  mount(how,
    h('div', { class: 'wrap' },
      h('h2', null, 'How it works'),
      h('p', { class: 'lead' }, m.howText),
      h('div', { class: 'grid3' }, m.steps.map((s, i) => card(null, h('div', { class: 'step-no' }, String(i + 1)), h('h3', null, s.title), h('p', { class: 'muted' }, s.text))))));

  mount(view,
    hero,
    notices,
    shop ? h('section', { class: 'section shop-section', 'data-testid': 'shop-section' }, h('div', { class: 'wrap' }, shop.el)) : null,
    h('section', { class: 'section surface' }, h('div', { class: 'wrap' },
      h('h2', null, m.featuresTitle),
      h('p', { class: 'lead' }, m.featuresText),
      h('div', { class: 'grid3' }, m.features.map((f) => card(null, h('div', { class: 'ico' }, icon(f.icon)), h('h3', null, f.title), h('p', { class: 'muted' }, f.text)))))),
    how,
    h('section', { class: 'section band' }, h('div', { class: 'wrap' },
      h('h2', null, m.videoTitle),
      h('p', { class: 'lead' }, m.videoText),
      h('div', { class: 'grid3' }, m.videoFeatures.map((f) => card(null, h('div', { class: 'ico' }, icon(f.icon)), h('h3', null, f.title), h('p', null, f.text)))),
      h('div', { class: 'cta-row band-cta' }, h('p', null, m.summary), button(m.cta, () => ctx.go(m.ctaTarget))))),
    h('div', { class: 'wrap host-link' }, h('a', { href: '#/host', 'data-testid': 'host-link' }, m.hostLink)));
}
