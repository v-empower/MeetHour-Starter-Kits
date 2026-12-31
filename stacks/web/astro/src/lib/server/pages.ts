// What each page renders with: the page frame (brand, links, theme colours in light and dark) and every page's texts.
// The interactive parts (booking, waiting room, meeting, host dashboard, shop) are public/js/*.js calling the kit API
// with the page's "#kit-data" JSON. Ported from the Laravel stack's PageController and Blade views.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { iconSvg } from './icons';
import { appName, env, fill, mode, paidBookings, payments, products, theme, useCase, vars } from './kit';
import { appRoot } from './settings';
import { themeCss } from './theme';

/** JSON for a <script type="application/json"> element: <, >, & and line separators written as \u escapes. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value ?? null)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** Root-relative URL of a file in public/ (dist/client/ once built), with its modification time so browsers fetch a changed file again. */
export function asset(path: string): string {
  const clean = path.replace(/^\/+/, '');
  for (const dir of ['public', join('dist', 'client')]) {
    const file = join(appRoot(), dir, clean);
    if (existsSync(file)) return `/${clean}?v=${Math.floor(statSync(file).mtimeMs)}`;
  }
  return `/${clean}`;
}

export type Shop = NonNullable<ReturnType<typeof shop>>;

/** The page frame's values (src/layouts/Layout.astro). */
export function frame(title = '', scripts: string[] = []) {
  const t = theme();
  const u = useCase();
  return {
    title,
    appName: appName(),
    theme: t,
    useCase: u,
    mode: mode(),
    themeCss: themeCss(t),
    description: t.texts?.text2 || t.summary,
    bookLink: u.pages.includes('book') || u.flow === 'queue',
    bookLabel: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
    brandIcon: iconSvg(t.icon || 'video', 20),
    year: new Date().getFullYear(),
    scripts: ['js/kit.js', ...scripts].map(asset),
    css: asset('css/kit.css'),
  };
}

export function home() {
  const u = useCase();
  const t = theme();
  const s = shop();
  const photo = t.photo ?? '';
  return {
    frame: frame('', s ? ['js/shop.js'] : []),
    theme: t,
    useCase: u,
    demo: mode() === 'demo',
    photo: /^https?:\/\//.test(photo) ? photo : `/${photo.replace(/^\/+/, '')}`,
    cta: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host',
    ctaLabel: fill(u.copy.cta),
    features: t.texts.features.map(([title, text], i) => ({ title, text, icon: iconSvg(t.featureIcons[i] ?? 'check') })),
    steps: u.copy.steps.map(([title, text]) => ({ title: fill(title), text: fill(text) })),
    videoFeatures: t.texts.videofeatures.map(([title, text], i) => ({ title, text, icon: iconSvg(t.videoFeatureIcons[i] ?? 'video') })),
    shop: s,
  };
}

export function book() {
  const u = useCase();
  const copy = u.copy.book;
  return {
    frame: frame('Book', ['js/book.js']),
    flow: u.flow,
    picker: ['one_to_one', 'group', 'webinar'].includes(u.flow),
    heading: fill(u.flow === 'queue' ? u.copy.cta : copy.title),
    intro: fill(copy.intro ?? ''),
    slotsTitle: fill(copy.slots ?? ''),
    sessionsTitle: fill(String(vars().nounPlural)),
    nameLabel: fill(copy.name ?? 'Your name'),
    emailLabel: fill(copy.email ?? 'E-mail'),
    notesLabel: copy.notes ? fill(copy.notes) : '',
    submit: fill(copy.submit ?? 'Book'),
    timezone: env.timezone,
    page: { flow: u.flow, copy, vars: vars(), timezone: env.timezone },
  };
}

export function waiting(id: string) {
  const u = useCase();
  const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
  // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
  const demoNote = mode() === 'demo' ? u.copy.demo?.booked ?? null : null;
  return {
    frame: frame('Waiting room', ['js/waiting.js']),
    page: { id, admit: Boolean(u.admit), flow: u.flow, copy, vars: vars(), timezone: env.timezone, demoNote, ...payPage() },
  };
}

export function visit(id: string) {
  const s = shop();
  return {
    frame: frame('Video call', [...(s ? ['js/shop.js'] : []), 'js/visit.js']),
    noun: String(vars().noun),
    page: { id, role: 'guest', copy: useCase().copy.visit, vars: vars(), timezone: env.timezone, ...payPage() },
    shop: s,
  };
}

export function host() {
  const u = useCase();
  const c = theme().colors;
  const plan = String(u.plan || 'developer');
  return {
    frame: frame('Host dashboard', ['js/host.js']),
    page: {
      title: fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: vars(), timezone: env.timezone,
      hint: mode() === 'demo' ? env.hostCode : null, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: mode() === 'live',
      colors: { primary: c.primary, dark: c.dark, accent: c.accent },
      // Use case features: the plan badge (Webinar plan), payments on bookings, the Orders tab, Observe silently.
      plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
      paidBookings: paidBookings(), pay: u.copy.pay ?? null, payProvider: payments()?.provider ?? null,
      shop: products().length ? u.copy.shop ?? null : null,
      observer: u.observer ? u.copy.observer ?? null : null,
      // Live mode: sessions whose Meet Hour meeting is scheduled say so.
      scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
    },
  };
}

/** The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). */
export function hostSession(id: string) {
  const u = useCase();
  return { frame: frame('Host', ['js/visit.js']), page: { id, role: 'host', hostLabel: u.hostLabel, vars: vars(), copy: {} } };
}

/** The silent observer's view of a session (use cases with observer: true), or null. */
export function hostObserve(id: string) {
  const u = useCase();
  if (!u.observer) return null;
  const observer = u.copy.observer ?? {};
  return {
    frame: frame(observer.title ?? 'Observing', ['js/visit.js']),
    page: { id, role: 'observer', hostLabel: u.hostLabel, vars: vars(), copy: {}, observer, icons: { observer: iconSvg('eye-off', 20) } },
  };
}

/** What the waiting room and the meeting page need for the payment step (paid bookings). */
function payPage() {
  const u = useCase();
  return paidBookings()
    ? { pay: u.copy.pay ?? {}, payments: payments(), icons: { pay: iconSvg('credit-card', 22) } }
    : { pay: null, payments: null };
}

/** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
export function shop() {
  const list = products();
  if (!list.length) return null;
  const u = useCase();
  const copy = u.copy.shop ?? {};
  return {
    products: list,
    copy,
    pay: u.copy.pay ?? {},
    provider: payments()?.provider ?? 'test',
    vars: vars(),
    title: fill(copy.title ?? 'Shop'),
    quantity: fill(copy.quantity ?? 'Quantity'),
    buy: fill(copy.buy ?? 'Buy'),
    giftIcon: iconSvg('gift', 22),
    infoIcon: iconSvg('info', 16),
  };
}

/** A valid id in a page address (the same as the kit API's ids). */
export const validId = (id: string | undefined): id is string => Boolean(id && /^[A-Za-z0-9_-]+$/.test(id));
