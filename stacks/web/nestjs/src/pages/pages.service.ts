// What each page renders with: the page frame (brand, links, theme colours in light and dark) and every page's texts.
// The interactive parts (booking, waiting room, meeting, host dashboard) are public/js/*.js calling the kit API with
// the page's "#kit-data" JSON. Ported from the Laravel stack's PageController and Blade views.
import { Injectable } from '@nestjs/common';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { iconSvg } from '../kit/icons';
import { KitConfigService } from '../kit/kit-config.service';
import { appRoot } from '../kit/settings';
import { formatMoney, type Vars } from '../kit/text';
import { themeCss } from '../kit/theme';

/** JSON for a <script type="application/json"> element: <, >, & and line separators written as \u escapes. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value ?? null)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
export function asset(path: string): string {
  const clean = path.replace(/^\/+/, '');
  try {
    return `/${clean}?v=${Math.floor(statSync(join(appRoot(), 'public', clean)).mtimeMs)}`;
  } catch {
    return `/${clean}`;
  }
}

@Injectable()
export class PagesService {
  constructor(private readonly kit: KitConfigService) {}

  /** The page frame's values (views/partials/head.ejs and foot.ejs) and the helpers every view uses. */
  frame(title?: string, scripts: string[] = []) {
    const k = this.kit;
    const theme = k.theme();
    const u = k.useCase();
    return {
      title: title ?? '',
      appName: k.appName(),
      kitTheme: theme,
      kitUseCase: u,
      mode: k.mode(),
      themeCss: themeCss(theme),
      description: theme.texts?.text2 || theme.summary,
      bookLink: u.pages.includes('book') || u.flow === 'queue',
      bookLabel: k.fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
      year: new Date().getFullYear(),
      scripts: ['js/kit.js', ...scripts],
      // Helpers for the views:
      fill: (s: string | undefined, extra: Vars = {}) => k.fill(s, extra),
      icon: (name: string, size?: number) => iconSvg(name, size),
      money: formatMoney,
      asset,
      json: scriptJson,
    };
  }

  home() {
    const u = this.kit.useCase();
    const shop = this.shop();
    const photo = this.kit.theme().photo ?? '';
    return {
      ...this.frame(undefined, shop ? ['js/shop.js'] : []),
      theme: this.kit.theme(),
      useCase: u,
      photo: /^https?:\/\//.test(photo) ? photo : `/${photo.replace(/^\/+/, '')}`,
      cta: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host',
      shop,
    };
  }

  book() {
    const u = this.kit.useCase();
    const k = this.kit;
    return {
      ...this.frame('Book', ['js/book.js']),
      flow: u.flow,
      copy: u.copy.book,
      heading: k.fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
      picker: ['one_to_one', 'group', 'webinar'].includes(u.flow),
      page: { flow: u.flow, copy: u.copy.book, vars: k.vars(), timezone: k.env.timezone },
    };
  }

  waiting(id: string) {
    const u = this.kit.useCase();
    const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
    // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    const demoNote = this.kit.mode() === 'demo' ? u.copy.demo?.booked ?? null : null;
    return {
      ...this.frame('Waiting room', ['js/waiting.js']),
      page: { id, admit: Boolean(u.admit), flow: u.flow, copy, vars: this.kit.vars(), timezone: this.kit.env.timezone, demoNote, ...this.payPage() },
    };
  }

  visit(id: string) {
    const shop = this.shop();
    return {
      ...this.frame('Video call', [...(shop ? ['js/shop.js'] : []), 'js/visit.js']),
      page: { id, role: 'guest', copy: this.kit.useCase().copy.visit, vars: this.kit.vars(), timezone: this.kit.env.timezone, ...this.payPage() },
      shop,
    };
  }

  host() {
    const k = this.kit;
    const u = k.useCase();
    const c = k.theme().colors;
    const plan = String(u.plan || 'developer');
    return {
      ...this.frame('Host dashboard', ['js/host.js']),
      page: {
        title: k.fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: k.vars(), timezone: k.env.timezone,
        hint: k.mode() === 'demo' ? k.hostCode() : null, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: k.mode() === 'live',
        colors: { primary: c.primary, dark: c.dark, accent: c.accent },
        // Use case features: the plan badge (Webinar plan), payments on bookings, the Orders tab, Observe silently.
        plan, planBadge: plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
        paidBookings: k.paidBookings(), pay: u.copy.pay ?? null, payProvider: k.payments() ? k.payments()!.provider : null,
        shop: k.products().length ? u.copy.shop ?? null : null,
        observer: u.observer ? u.copy.observer ?? null : null,
        // Live mode: sessions whose Meet Hour meeting is scheduled say so.
        scheduledLabel: u.copy.demo?.scheduled ?? 'Scheduled on Meet Hour',
      },
    };
  }

  /** The host's side of a session: joins as moderator. */
  hostSession(id: string) {
    const u = this.kit.useCase();
    return { ...this.frame('Host', ['js/visit.js']), page: { id, role: 'host', hostLabel: u.hostLabel, vars: this.kit.vars(), copy: {} } };
  }

  /** The silent observer's view of a session (use cases with observer: true), or null. */
  hostObserve(id: string) {
    const u = this.kit.useCase();
    if (!u.observer) return null;
    const observer = u.copy.observer ?? {};
    return {
      ...this.frame(observer.title ?? 'Observing', ['js/visit.js']),
      page: { id, role: 'observer', hostLabel: u.hostLabel, vars: this.kit.vars(), copy: {}, observer, icons: { observer: iconSvg('eye-off', 20) } },
    };
  }

  notFound() {
    return this.frame('Not found');
  }

  /** What the waiting room and the meeting page need for the payment step (paid bookings). */
  private payPage() {
    const u = this.kit.useCase();
    return this.kit.paidBookings()
      ? { pay: u.copy.pay ?? {}, payments: this.kit.payments(), icons: { pay: iconSvg('credit-card', 22) } }
      : { pay: null, payments: null };
  }

  /** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
  private shop() {
    const products = this.kit.products();
    if (!products.length) return null;
    const u = this.kit.useCase();
    return { products, copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: this.kit.payments()?.provider ?? 'test', vars: this.kit.vars() };
  }
}
