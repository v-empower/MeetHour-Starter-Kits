// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
import { endedModel } from '../lib/screens';
import { state } from '../state';
import { button, card, h, icon, mount, muted, page } from '../ui/dom';
import type { ScreenContext } from '../ui/context';

export function endedScreen(view: HTMLElement, ctx: ScreenContext): void {
  const m = endedModel(state.kit.useCase, ctx.query.who);
  const id = ctx.query.id;
  mount(view, page(null, card({ class: 'narrow ended', 'data-testid': 'ended' },
    h('div', { class: 'ico' }, icon('check', 26)),
    h('h1', null, m.title),
    muted(m.text),
    h('div', { class: 'actions' },
      button(m.back, () => ctx.go(m.backTo), { testId: 'ended-back' }),
      m.rejoin && id ? button('Rejoin', () => ctx.replace(`/visit/${encodeURIComponent(id)}`), { variant: 'ghost', icon: 'video', testId: 'ended-rejoin' }) : null,
      m.bookAgain ? button(m.bookAgain, () => ctx.replace('/book'), { variant: 'ghost' }) : null))));
}
