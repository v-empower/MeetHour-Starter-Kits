// What each page hands the browser scripts in public/js (the #kit-data and #kit-shop JSON), built from the kit API's
// GET /api/kit/config answer. Pure functions, so the tests check them for every theme × use case.
import type { ConfigAnswer, PublicProduct, Vars } from '../../shared/types/kit';
import { fillWith, varsFor } from '../../shared/utils/fill';
import { featherIcon } from '../../shared/utils/icon';

/** Fill {noun}, {host}, {guest} ... in a text of this kit's use case. */
export function kitFill(kit: ConfigAnswer) {
  const vars = varsFor(kit.useCase);
  return (text: string | undefined | null, extra: Vars = {}) => fillWith(text, { ...vars, ...extra });
}

/** Bookings are paid before joining (paid sessions, marketplace). */
export function paidBookings(kit: ConfigAnswer): boolean {
  return kit.payments?.mode === 'booking' && Number(kit.payments.price) > 0;
}

/** The booking page (public/js/book.js). */
export function bookData(kit: ConfigAnswer) {
  const u = kit.useCase;
  return { flow: u.flow, copy: u.copy.book, vars: varsFor(u), timezone: kit.timezone };
}

/** What the waiting room and the meeting page need for the payment step (paid bookings). */
function payData(kit: ConfigAnswer) {
  return paidBookings(kit)
    ? { pay: kit.useCase.copy.pay ?? {}, payments: kit.payments, icons: { pay: featherIcon('credit-card', 22) } }
    : { pay: null, payments: null };
}

/** The waiting room (public/js/waiting.js). */
export function waitingData(kit: ConfigAnswer, id: string) {
  const u = kit.useCase;
  const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
  // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
  const demoNote = kit.mode === 'demo' ? u.copy.demo?.booked ?? null : null;
  return { id, admit: Boolean(u.admit), flow: u.flow, copy, vars: varsFor(u), timezone: kit.timezone, demoNote, ...payData(kit) };
}

/** The guest's meeting page (public/js/visit.js). */
export function visitData(kit: ConfigAnswer, id: string) {
  return { id, role: 'guest', copy: kit.useCase.copy.visit, vars: varsFor(kit.useCase), timezone: kit.timezone, ...payData(kit) };
}

/** The host's meeting view, or the silent observer's (public/js/visit.js). */
export function hostSessionData(kit: ConfigAnswer, id: string, role: 'host' | 'observer') {
  const u = kit.useCase;
  const base = { id, role, hostLabel: u.hostLabel, vars: varsFor(u), copy: {} };
  return role === 'observer' ? { ...base, observer: u.copy.observer ?? {}, icons: { observer: featherIcon('eye-off', 20) } } : base;
}

/** The host dashboard (public/js/host.js). */
export function hostData(kit: ConfigAnswer, products: PublicProduct[]) {
  const u = kit.useCase;
  const c = kit.theme.colors;
  const plan = String(u.plan || 'developer');
  return {
    title: kitFill(kit)(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: varsFor(u), timezone: kit.timezone,
    hint: kit.hostCodeHint, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: kit.mode === 'live',
    colors: { primary: c.primary, dark: c.dark, accent: c.accent },
    // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
    plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
    paidBookings: paidBookings(kit), pay: u.copy.pay ?? null, payProvider: kit.payments?.provider ?? null,
    shop: products.length ? u.copy.shop ?? null : null,
    observer: u.observer ? u.copy.observer ?? null : null,
    // Live mode: sessions whose Meet Hour meeting is scheduled say so.
    scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
  };
}

export interface ShopData {
  products: PublicProduct[];
  copy: Record<string, string>;
  pay: Record<string, string>;
  provider: 'stripe' | 'test';
  vars: Vars;
}

/** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
export function shopData(kit: ConfigAnswer, products: PublicProduct[]): ShopData | null {
  if (!products.length) return null;
  const u = kit.useCase;
  return { products, copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: kit.payments?.provider ?? 'test', vars: varsFor(u) };
}

/** JSON for a <script type="application/json"> element: nothing in it can end the element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Ids in page links: letters, digits, _ and - (anything else is a 404). */
export const KIT_ID = /^[A-Za-z0-9_-]+$/;
