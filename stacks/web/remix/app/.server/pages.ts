// What each page's loader hands its component: the theme, the use case's texts (filled with {noun}, {host} ...), the
// use case features (payment step, shop, Observe silently, plan badge) and the sample data that is ready on the server.
import { appName, env, fill, mode, paidBookings, payments, theme, useCase, vars } from './kit';
import { svg } from './icons';
import { cssVars, tokens } from './theme';
import * as kit from './service';
import { isHost } from './host';
import { formatClock } from '../lib/fill';
import type { PayData, ShopData, Texts } from '../lib/types';

const fillAll = (texts: Texts | undefined): Texts =>
  Object.fromEntries(Object.entries(texts ?? {}).map(([k, v]) => [k, typeof v === 'string' ? fill(v) : v]));

/** The page frame: theme colours (light and dark), the header's brand and links, the footer. */
export function frame() {
  const t = theme();
  const u = useCase();
  const { light, dark } = tokens(t);
  // Light by default, dark with the system setting, and the switch's choice (data-scheme) over both.
  const themeCss = `:root{${cssVars(light)};color-scheme:light}
@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${cssVars(dark)};color-scheme:dark}}
:root[data-scheme="dark"]{${cssVars(dark)};color-scheme:dark}`;
  return {
    appName: appName(),
    description: t.texts.text2 || t.summary,
    themeCss,
    logo: t.logo && /^(https:\/\/|\/)/.test(t.logo) ? t.logo : null,
    icon: svg(t.icon || 'video', 20),
    bookLink: u.pages.includes('book') || u.flow === 'queue',
    bookLabel: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
    hostLabel: u.hostLabel,
    mode: mode(),
    // White-label kits name no video provider on their own pages.
    whiteLabel: Boolean(u.whiteLabel),
    year: new Date().getFullYear(),
  };
}
export type Frame = ReturnType<typeof frame>;

/** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
export function shop(): ShopData | null {
  const { products } = kit.products();
  if (!products.length) return null;
  const u = useCase();
  const v = vars();
  return {
    products, copy: fillAll(u.copy.shop), pay: u.copy.pay ?? {}, provider: payments()?.provider ?? 'test',
    vars: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])), icons: { gift: svg('gift', 22), info: svg('info', 16) },
  };
}

/** What the waiting room and the meeting page need for the payment step (paid bookings), or null. */
export function payStep(): PayData | null {
  const p = payments();
  return paidBookings() && p ? { pay: useCase().copy.pay ?? {}, payments: p, icon: svg('credit-card', 22) } : null;
}

export function home() {
  const t = theme();
  const u = useCase();
  return {
    texts: t.texts,
    summary: t.summary,
    photo: /^https?:\/\//.test(t.photo) ? t.photo : `/${t.photo.replace(/^\//, '')}`,
    featureIcons: t.texts.features.map((_, i) => svg(t.featureIcons[i] ?? 'check')),
    videoIcons: t.texts.videofeatures.map((_, i) => svg(t.videoFeatureIcons[i] ?? 'video')),
    demo: mode() === 'demo',
    cta: { href: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host', label: fill(u.copy.cta) },
    how: { summary: u.summary, steps: u.copy.steps.map(([title, text]) => [fill(title), fill(text)] as [string, string]) },
    shop: shop(),
  };
}

const ymd = (d: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** The next weekdays in the kit's time zone (one-to-one booking: the day buttons). */
export function nextDays(count: number, timeZone = env.timezone) {
  const out: { date: string; weekday: string; label: string }[] = [];
  for (let i = 0; out.length < count && i < 14; i++) {
    const d = new Date(Date.now() + i * 86_400_000);
    const weekday = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' }).format(d);
    if (weekday === 'Sat' || weekday === 'Sun') continue;
    out.push({ date: ymd(d, timeZone), weekday, label: new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(d) });
  }
  return out;
}

/** Booking: free times of the chosen day (one-to-one), the timetable (classes, webinars) or nothing (the queue). */
export function book(url: URL) {
  const u = useCase();
  const tz = env.timezone;
  const days = u.flow === 'one_to_one' ? nextDays(7, tz) : [];
  const asked = url.searchParams.get('date') ?? '';
  const day = days.find((d) => d.date === asked)?.date ?? days[0]?.date ?? '';
  const slots = u.flow === 'one_to_one' && day ? kit.slots(day).slots.map((s) => ({ ...s, label: formatClock(s.startsAt, tz) })) : [];
  const sessions = u.flow === 'group' || u.flow === 'webinar' ? kit.sessions().sessions : [];
  return {
    flow: u.flow,
    heading: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
    copy: fillAll(u.copy.book),
    sessionsTitle: fill(u.session.nounPlural),
    timezone: tz,
    days, day, slots, sessions,
  };
}

export function waiting(id: string) {
  const u = useCase();
  const w = u.copy.waiting;
  return {
    id, admit: Boolean(u.admit), flow: u.flow,
    copy: {
      title: w.title ?? '', text: w.text ?? '', checkin: w.checkin ?? '', tips: Array.isArray(w.tips) ? w.tips : [],
      done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '',
    },
    vars: vars(), timezone: env.timezone,
    // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    demoNote: mode() === 'demo' ? u.copy.demo?.booked ?? null : null,
    pay: payStep(),
  };
}

export function visit(id: string) {
  const u = useCase();
  return { id, copy: fillAll(u.copy.visit), vars: vars(), noun: u.session.noun, timezone: env.timezone, pay: payStep(), shop: shop() };
}

/** The host dashboard: its texts and features, and the overview when the host is signed in. */
export function host(request: Request) {
  const u = useCase();
  const t = theme();
  const plan = String(u.plan || 'developer');
  const signedIn = isHost(request);
  const p = payments();
  return {
    signedIn,
    overview: signedIn ? kit.overview() : null,
    title: fill(u.copy.host.title),
    flow: u.flow, admit: Boolean(u.admit), copy: fillAll(u.copy.host), vars: vars(), timezone: env.timezone,
    hint: mode() === 'demo' ? env.hostCode : null,
    hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: mode() === 'live',
    colors: { primary: t.colors.primary, dark: t.colors.dark, accent: t.colors.accent },
    // Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
    plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
    paidBookings: paidBookings(), pay: u.copy.pay ?? null, payProvider: p ? p.provider : null,
    shop: kit.products().products.length ? fillAll(u.copy.shop) : null,
    observer: u.observer ? u.copy.observer ?? {} : null,
    // Live mode: sessions whose Meet Hour meeting is scheduled say so.
    scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
  };
}

/** The host's side of a session (role host) or the silent observer's (role observer, quality review). */
export function hostSession(id: string, role: 'host' | 'observer') {
  const u = useCase();
  return {
    id, role, hostLabel: u.hostLabel,
    observer: role === 'observer' ? u.copy.observer ?? {} : null,
    icon: role === 'observer' ? svg('eye-off', 20) : '',
  };
}
