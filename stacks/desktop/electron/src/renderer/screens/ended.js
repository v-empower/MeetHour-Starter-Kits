// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
import { endedModel } from '../../shared/screens.js';
import { state } from '../state.js';
import { button, card, h, icon, mount, muted, page } from '../dom.js';

export function endedScreen(view, ctx) {
  const m = endedModel(state.kit.useCase, ctx.query.who);
  const id = ctx.query.id;
  mount(view, page(null, card({ class: 'narrow ended', 'data-testid': 'ended' },
    h('div', { class: 'ico' }, icon('check', 26)),
    h('h1', null, m.title),
    muted(m.text),
    h('div', { class: 'actions' },
      button(m.back, () => ctx.go(m.backTo), { testId: 'ended-back' }),
      m.rejoin && id ? button('Rejoin', () => ctx.replace(`/visit/${encodeURIComponent(id)}`), { variant: 'ghost', icon: 'video' }) : null,
      m.bookAgain ? button(m.bookAgain, () => ctx.replace('/book'), { variant: 'ghost' }) : null))));
}
