// What each page renders, for the server load functions in src/routes: the page frame (brand, links, theme colours in
// light and dark, footer), the theme's texts, the use case's words, the payment step of paid bookings and the shop of use
// cases that sell. Interactive parts read their part as the page's #kit-data JSON (static/js/*.js).
import { appName, env, fill, mode, paidBookings, payments, theme, useCase, vars, type Texts } from './kit';
import { products } from './service';
import { themeCss } from '$lib/theme';
import { icon } from '$lib/icon';

/** The page frame: src/routes/+layout.svelte. */
export function frame() {
  const t = theme();
  const u = useCase();
  return {
    appName: appName(),
    brand: { icon: t.icon || 'video', logo: t.logo ?? null },
    themeCss: themeCss(t),
    description: t.texts?.text2 || t.summary,
    bookLink: u.pages.includes('book') || u.flow === 'queue',
    bookLabel: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
    hostLabel: u.hostLabel,
    demo: mode() === 'demo',
    // White-label kits name no video provider on their own pages.
    meetHourCredit: !u.whiteLabel,
    year: new Date().getFullYear(),
  };
}

export type Shop = ReturnType<typeof shop>;

/** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
export function shop() {
  const list = products().products;
  if (!list.length) return null;
  const u = useCase();
  const copy = u.copy.shop ?? {};
  return {
    products: list,
    title: fill(copy.title ?? 'Shop'), buy: fill(copy.buy ?? 'Buy'), quantity: fill(copy.quantity ?? 'Quantity'),
    provider: payments()?.provider ?? 'test',
    testNote: u.copy.pay?.test ?? 'Test payment: no money is taken.',
    // static/js/shop.js
    data: { copy, pay: u.copy.pay ?? {}, provider: payments()?.provider ?? 'test', vars: vars() },
  };
}

/** What the waiting room and the meeting page need for the payment step (paid bookings). */
function payPage() {
  const u = useCase();
  return paidBookings()
    ? { pay: u.copy.pay ?? {}, payments: payments(), icons: { pay: icon('credit-card', 22) } }
    : { pay: null, payments: null };
}

/** Home: the theme's banner photo and texts, the use case's call to action, the shop, features and "How it works". */
export function home() {
  const t = theme();
  const u = useCase();
  const photo = /^https?:\/\//.test(t.photo ?? '') ? t.photo : `/${String(t.photo ?? '').replace(/^\/+/, '')}`;
  return {
    photo,
    texts: t.texts,
    summary: t.summary,
    featureIcons: t.featureIcons ?? [],
    videoFeatureIcons: t.videoFeatureIcons ?? [],
    cta: { href: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host', label: fill(u.copy.cta) },
    howItWorks: u.summary,
    steps: u.copy.steps.map(([title, text]) => [fill(title), fill(text)] as [string, string]),
    shop: shop(),
  };
}

/** Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). */
export function book() {
  const u = useCase();
  const copy: Texts = u.copy.book;
  return {
    title: 'Book',
    flow: u.flow,
    heading: fill(u.flow === 'queue' ? u.copy.cta : copy.title),
    intro: fill(copy.intro ?? ''),
    labels: {
      slots: fill(copy.slots ?? ''), sessions: fill(String(vars().nounPlural)), name: fill(copy.name ?? 'Your name'),
      email: fill(copy.email ?? 'E-mail'), notes: copy.notes ? fill(copy.notes) : null, submit: fill(copy.submit ?? 'Book'),
    },
    timezone: env.timezone,
    page: { flow: u.flow, copy, vars: vars(), timezone: env.timezone },
    scripts: ['js/book.js'],
  };
}

/** Waiting room: the booking, check-in, the payment step, and the meeting once the guest is let in or it is time. */
export function waiting(id: string) {
  const u = useCase();
  const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
  // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
  const demoNote = mode() === 'demo' ? u.copy.demo?.booked ?? null : null;
  return {
    title: 'Waiting room',
    page: { id, admit: Boolean(u.admit), flow: u.flow, copy, vars: vars(), timezone: env.timezone, demoNote, ...payPage() },
    scripts: ['js/waiting.js'],
  };
}

/** The guest's meeting (or the payment step while a paid booking is unpaid); use cases that sell show the shop. */
export function visit(id: string) {
  const u = useCase();
  const s = shop();
  return {
    title: 'Video call',
    noun: String(vars().noun),
    page: { id, role: 'guest', copy: u.copy.visit, vars: vars(), timezone: env.timezone, ...payPage() },
    shop: s,
    scripts: ['js/visit.js', ...(s ? ['js/shop.js'] : [])],
  };
}

/** The host dashboard: static/js/host.js signs in with the host code and runs the tabs. */
export function host() {
  const u = useCase();
  const c = theme().colors;
  const plan = String(u.plan || 'developer');
  return {
    title: 'Host dashboard',
    page: {
      title: fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: vars(), timezone: env.timezone,
      hint: mode() === 'demo' ? env.hostCode : null, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: mode() === 'live',
      colors: { primary: c.primary, dark: c.dark, accent: c.accent },
      // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
      plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
      paidBookings: paidBookings(), pay: u.copy.pay ?? null, payProvider: payments() ? payments()?.provider : null,
      shop: products().products.length ? u.copy.shop ?? null : null,
      observer: u.observer ? u.copy.observer ?? null : null,
      // Live mode: sessions whose Meet Hour meeting is scheduled say so.
      scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
    },
    scripts: ['js/host.js'],
  };
}

/** The host's side of a session (moderator), or the silent observer's (quality review): null when it has no observer. */
export function hostSession(id: string, observer = false) {
  const u = useCase();
  if (observer && !u.observer) return null;
  const o = u.copy.observer ?? {};
  return {
    title: observer ? o.title ?? 'Observing' : 'Host',
    page: observer
      ? { id, role: 'observer', hostLabel: u.hostLabel, vars: vars(), copy: {}, observer: o, icons: { observer: icon('eye-off', 20) } }
      : { id, role: 'host', hostLabel: u.hostLabel, vars: vars(), copy: {} },
    scripts: ['js/visit.js'],
  };
}
