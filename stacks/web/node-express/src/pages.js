// The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard.
// Each page gets its texts here (views/*.ejs inside views/layout.ejs); public/js/*.js does the rest with the kit API,
// reading the page's data from the #kit-data JSON.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { appName, env, fill, mode, root, theme, useCase, vars } from './kit.js';
import { payments } from './service.js';
import { themeCss } from './theme.js';
import { icon } from './icon.js';

/** @typedef {import('express').Response} Response */

const ID = /^[A-Za-z0-9_-]+$/;

/** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
export function asset(/** @type {string} */ path) {
  try {
    return `/${path}?v=${Math.floor(statSync(join(root, 'public', path)).mtimeMs / 1000)}`;
  } catch {
    return `/${path}`;
  }
}

/** JSON for a <script type="application/json"> element: nothing in it can end the element. */
export function scriptJson(/** @type {unknown} */ value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** The shop of use cases that sell (live shopping, fundraising), for public/js/shop.js; null for the rest. */
function shopData() {
  const u = useCase();
  const p = payments();
  if (p?.mode !== 'products') return null;
  const iconName = u.key === 'fundraising' ? 'heart' : 'shopping-bag';
  return { copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: p.provider, icon: iconName, iconSvg: icon(iconName) };
}

/** What the page frame (views/layout.ejs) shows: brand, links, theme colours (light and dark), footer. */
function frame() {
  const t = theme();
  const u = useCase();
  return {
    appName: appName(), kitTheme: t, kitUseCase: u, mode: mode(), themeCss: themeCss(t),
    description: t.texts?.text2 || t.summary,
    bookLink: u.pages.includes('book') || u.flow === 'queue',
    bookLabel: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
    // White-label kits show no Meet Hour branding.
    meetHourCredit: !u.whiteLabel,
    year: new Date().getFullYear(),
    asset, icon, fill, scriptJson,
  };
}

/**
 * Render a page inside the frame.
 * @param {Response} res
 * @param {string} view
 * @param {{ title?: string, page?: Record<string, unknown>, scripts?: string[], status?: number } & Record<string, unknown>} locals
 */
export async function render(res, view, { title = '', page, scripts = [], status = 200, ...locals }) {
  const shared = frame();
  const app = res.app;
  const renderView = (/** @type {string} */ name, /** @type {object} */ data) => new Promise((resolve, reject) => {
    app.render(name, data, (err, html) => (err ? reject(err) : resolve(html)));
  });
  const body = await renderView(view, { ...shared, ...locals, page });
  const html = await renderView('layout', { ...shared, title, page, scripts, body });
  res.status(status).set('Cache-Control', 'no-store').type('html').send(html);
}

export function pageRouter() {
  const router = express.Router();

  router.get('/', (req, res) => {
    const t = theme();
    const u = useCase();
    const photo = /^https?:\/\//.test(t.photo ?? '') ? t.photo : `/${String(t.photo ?? '').replace(/^\/+/, '')}`;
    const shop = shopData();
    return render(res, 'home', {
      theme: t, useCase: u, photo, cta: u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host', hasShop: Boolean(shop),
      ...(shop ? { page: { shop }, scripts: ['js/shop.js'] } : {}),
    });
  });

  router.get('/book', (req, res) => {
    const u = useCase();
    return render(res, 'book', {
      title: 'Book', scripts: ['js/book.js'],
      flow: u.flow, copy: u.copy.book, heading: fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title),
      page: { flow: u.flow, copy: u.copy.book, vars: vars(), timezone: env.timezone },
    });
  });

  router.get('/visit/:id/waiting', (req, res, next) => {
    if (!ID.test(req.params.id)) return next();
    const u = useCase();
    const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
    return render(res, 'waiting', {
      title: 'Waiting room', scripts: ['js/waiting.js'],
      page: { id: req.params.id, admit: Boolean(u.admit), flow: u.flow, copy, vars: vars(), timezone: env.timezone, payments: payments(), payCopy: u.copy.pay ?? {},
        // Demo mode schedules nothing ahead: the room is made at the first join.
        demoNote: mode() === 'demo' ? u.copy.demo?.booked ?? null : null },
    });
  });

  router.get('/visit/:id', (req, res, next) => {
    if (!ID.test(req.params.id)) return next();
    const shop = shopData();
    return render(res, 'visit', {
      title: 'Video call', scripts: [...(shop ? ['js/shop.js'] : []), 'js/visit.js'],
      page: { id: req.params.id, role: 'guest', copy: useCase().copy.visit, vars: vars(), shop },
    });
  });

  router.get('/host', (req, res) => {
    const u = useCase();
    const c = theme().colors;
    return render(res, 'host', {
      title: 'Host dashboard', scripts: ['js/host.js'],
      page: {
        title: fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: vars(), timezone: env.timezone,
        hint: mode() === 'demo' ? env.hostCode : null, hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: mode() === 'live',
        colors: { primary: c.primary, dark: c.dark, accent: c.accent },
        sells: payments()?.mode === 'products', observer: Boolean(u.observer), planBadge: u.plan === 'webinar' ? u.copy.plan?.webinar ?? null : null,
        shopCopy: u.copy.shop ?? {}, payCopy: u.copy.pay ?? {}, observerCopy: u.copy.observer ?? {}, scheduledLabel: u.copy.demo?.scheduled ?? null,
      },
    });
  });

  router.get('/host/session/:id', (req, res, next) => {
    if (!ID.test(req.params.id)) return next();
    const u = useCase();
    return render(res, 'host-session', {
      title: 'Host', scripts: ['js/visit.js'],
      page: { id: req.params.id, role: 'host', hostLabel: u.hostLabel, vars: vars(), copy: {}, observerCopy: u.copy.observer ?? {} },
    });
  });

  return router;
}

/** Unknown pages: a themed 404. */
export function notFoundPage(/** @type {import('express').Request} */ req, /** @type {Response} */ res) {
  return render(res, '404', { title: 'Not found', status: 404 });
}
