// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
// A new booking goes to the payment step when it must be paid first (paid sessions, marketplace), else to the waiting
// room. Demo mode says nothing is scheduled ahead (copy.demo.booked).
import { errorMessage, isUnreachable, KitApiError, type Session, type Slot } from '../lib/api';
import { formatClock, formatTime, nextWeekdays, ymd } from '../lib/fill';
import { demoBookedNote, isEmail } from '../lib/features';
import { bookModel, seatsLabel } from '../lib/screens';
import { api, state } from '../state';
import { alertBox, badge, busy, button, card, field, h, loading, mount, muted, note, page } from '../ui/dom';
import type { ScreenContext } from '../ui/context';
import { loadProblem } from '../ui/problems';

export function bookScreen(view: HTMLElement, ctx: ScreenContext): void {
  const u = state.kit.useCase;
  const m = bookModel(u);
  const flow = u.flow;
  const days = nextWeekdays(7);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let day = ymd(days[0]);
  let pick = '';
  const problem = h('div');
  const pickerBody = h('div');
  const error = h('div', { 'aria-live': 'polite' });

  const name = field(m.name, { autocomplete: 'name', maxLength: 60, testId: 'book-name' });
  const email = field(m.email, { kind: 'email', autocomplete: 'email', testId: 'book-email' });
  const notes = m.notes ? field(m.notes, { kind: 'textarea', maxLength: 500, testId: 'book-notes' }) : null;
  const submit = button(m.submit, null, { testId: 'book-submit' });
  submit.addEventListener('click', () => void busy(submit, book));

  async function load(): Promise<void> {
    mount(problem);
    try {
      if (flow === 'one_to_one') {
        mount(pickerBody, loading());
        const r = await api.slots(day);
        if (ctx.alive()) drawSlots(r.slots, r.timezone);
      } else if (flow === 'group' || flow === 'webinar') {
        mount(pickerBody, loading());
        const r = await api.sessions();
        if (!pick) pick = r.sessions.find((s) => s.seatsLeft > 0)?.id ?? '';
        if (ctx.alive()) drawSessions(r.sessions);
      }
    } catch (e) {
      if (!ctx.alive()) return;
      mount(pickerBody);
      mount(problem, loadProblem(e, () => void load(), ctx.go));
    }
  }

  function drawSlots(slots: Slot[], timezone: string): void {
    const dayButtons = h('div', { class: 'days', role: 'group', 'aria-label': 'Day', 'data-testid': 'days' }, days.map((d) => h('button', {
      type: 'button', class: 'day', 'aria-pressed': ymd(d) === day ? 'true' : 'false',
      onclick: () => { day = ymd(d); pick = ''; void load(); },
    }, h('small', null, d.toLocaleDateString(undefined, { weekday: 'short' })), d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))));
    const times: HTMLElement | null = slots.length ? h('div', { class: 'slots', role: 'group', 'aria-label': 'Time', 'data-testid': 'slots' }) : null;
    for (const s of slots) {
      const b = h('button', {
        type: 'button', class: 'slot', disabled: !s.available, 'aria-pressed': pick === s.startsAt ? 'true' : 'false',
        'aria-label': `${formatClock(s.startsAt)}${s.available ? '' : ', taken'}`,
        onclick: () => {
          pick = s.startsAt;
          for (const other of times?.querySelectorAll('.slot') ?? []) other.setAttribute('aria-pressed', 'false');
          b.setAttribute('aria-pressed', 'true');
        },
      }, formatClock(s.startsAt));
      times?.append(b);
    }
    mount(pickerBody, dayButtons, times ?? muted(m.noSlots),
      h('p', { class: 'muted small' }, `Times in your time zone${deviceZone ? ` (${deviceZone})` : ''}.${timezone && deviceZone && timezone !== deviceZone ? ` The ${u.hostLabel.toLowerCase()} works in ${timezone}.` : ''}`));
  }

  function drawSessions(sessions: Session[]): void {
    if (!sessions.length) {
      mount(pickerBody, muted('Nothing scheduled yet.'));
      return;
    }
    const listEl = h('div', { class: 'list', role: 'radiogroup', 'data-testid': 'sessions' });
    for (const s of sessions) {
      const seats = seatsLabel(u, s.seatsLeft);
      const row = h('button', {
        type: 'button', class: 'row session-pick', role: 'radio', disabled: !s.seatsLeft, 'data-testid': `session-${s.id}`,
        'aria-checked': pick === s.id ? 'true' : 'false', 'aria-pressed': pick === s.id ? 'true' : 'false',
        onclick: () => {
          pick = s.id;
          for (const other of listEl.querySelectorAll('.session-pick')) { other.setAttribute('aria-pressed', 'false'); other.setAttribute('aria-checked', 'false'); }
          row.setAttribute('aria-pressed', 'true');
          row.setAttribute('aria-checked', 'true');
        },
      },
      h('span', { class: 'who' }, h('strong', null, s.title), h('span', { class: 'muted' }, `${formatTime(s.startsAt)} · ${s.durationMin} min`)),
      badge(s.status === 'live' ? `Live · ${seats}` : seats, s.status === 'live' ? 'live' : s.seatsLeft ? '' : 'wait'));
      listEl.append(row);
    }
    mount(pickerBody, listEl);
  }

  async function book(): Promise<void> {
    mount(error);
    const fail = (text: string) => { mount(error, alertBox(text, 'error', 'book-error')); };
    if (flow !== 'queue' && !pick) return fail(flow === 'one_to_one' ? 'Please pick a time.' : `Please pick a ${u.session.noun}.`);
    if (!name.input.value.trim()) return fail('Please enter your name.');
    const mail = email.input.value.trim();
    // A queue takes the name alone; everything else needs an e-mail (contract "Booking rules").
    if ((flow !== 'queue' || mail) && !isEmail(mail)) return fail('Please enter a valid e-mail address.');
    try {
      const r = await api.book({
        name: name.input.value.trim(), email: mail, notes: notes ? notes.input.value.trim() : '',
        ...(flow === 'one_to_one' ? { startsAt: pick } : {}),
        ...(flow === 'group' || flow === 'webinar' ? { sessionId: pick } : {}),
      });
      // Paid bookings: the payment step first (the seat is held meanwhile).
      ctx.replace(m.next(r.booking).replace('[id]', encodeURIComponent(r.booking.id)));
    } catch (e) {
      if (isUnreachable(e)) mount(problem, loadProblem(e, () => void load(), ctx.go));
      else fail(errorMessage(e));
      // A taken slot or a full session: show the fresh picture.
      if (e instanceof KitApiError && (e.code === 'taken' || e.code === 'full' || e.status === 409)) void load();
    }
  }

  const demoNote = demoBookedNote(u, state.mode);
  mount(view, page(m.title,
    m.intro ? h('p', { class: 'lead muted' }, m.intro) : null,
    problem,
    h('div', { class: 'layout-2' },
      m.picker !== 'none' ? card({ 'data-testid': 'picker' }, h('h2', null, m.pickerTitle), pickerBody) : null,
      card({ class: 'book-form', 'data-testid': 'book-form' },
        m.picker === 'none' ? h('h2', null, m.submit) : null,
        error, name.el, email.el, notes?.el, submit,
        note(demoNote, 'demo-note', 'demo-note')))));
  void load();
}
