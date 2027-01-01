// The kit's pages. Every page URL answers with the Vue app's index.html, filled in for this kit: the theme colours
// (light, dark, and the switch's choice), the light / dark boot script, the page title and description, and the page
// data (theme texts, the use case's flow and texts, time zone ...) the Vue app starts from. So the first paint already
// has the theme and its texts, and the Vue app (src/) does the rest with the kit API.
import feather from 'feather-icons';
import { appName, env, mode, payments, theme, useCase, vars } from './lib/kit';
import { cssVars, tokens } from './lib/theme';
import { products } from './lib/service';
import type { PageData } from '../shared/page-data';

/** The page routes, as in src/router.ts. An id is letters, digits, _ and -. */
export const PAGES: { name: string; pattern: RegExp; title: string }[] = [
  { name: 'home', pattern: /^\/$/, title: '' },
  { name: 'book', pattern: /^\/book$/, title: 'Book' },
  { name: 'waiting', pattern: /^\/visit\/[\w-]+\/waiting$/, title: 'Waiting room' },
  { name: 'visit', pattern: /^\/visit\/[\w-]+$/, title: 'Video call' },
  { name: 'host', pattern: /^\/host$/, title: 'Host dashboard' },
  { name: 'host-session', pattern: /^\/host\/session\/[\w-]+$/, title: 'Host' },
];

export function matchPage(path: string): { name: string; title: string; status: number } {
  const page = PAGES.find((p) => p.pattern.test(path));
  return page ? { name: page.name, title: page.title, status: 200 } : { name: 'not-found', title: 'Not found', status: 404 };
}

/** Light by default, dark with the system setting, and the switch's choice (data-scheme) over both. */
export function themeCss(): string {
  const { light, dark } = tokens(theme());
  return `:root{${cssVars(light)};color-scheme:light}
@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${cssVars(dark)};color-scheme:dark}}
:root[data-scheme="dark"]{${cssVars(dark)};color-scheme:dark}`;
}

/** Applies the light / dark choice kept on this device before the page paints. */
export const BOOT_SCRIPT = `try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}`;

/** What the Vue app starts from (the same for every page). */
export function pageData(): PageData {
  const t = theme();
  const u = useCase();
  const photo = /^https?:\/\//.test(t.photo ?? '') ? t.photo : `/${String(t.photo ?? '').replace(/^\//, '')}`;
  const icons: Record<string, string> = {};
  // The theme's icons, the fallbacks, and the shop's (live shopping: a bag, fundraising: a heart).
  for (const name of [t.icon, ...t.featureIcons, ...t.videoFeatureIcons, 'check', 'video', 'circle', 'shopping-bag', 'heart']) {
    const icon = (feather.icons as Record<string, feather.FeatherIcon>)[name];
    if (icon) icons[name] = icon.contents;
  }
  return {
    appName: appName(),
    mode: mode(),
    timezone: env.timezone,
    hint: mode() === 'demo' ? env.hostCode : null,
    vars: vars(),
    theme: {
      key: t.key, name: t.name, icon: t.icon, logo: t.logo ?? null, photo, summary: t.summary, texts: t.texts,
      featureIcons: t.featureIcons, videoFeatureIcons: t.videoFeatureIcons, colors: { primary: t.colors.primary, dark: t.colors.dark, accent: t.colors.accent },
    },
    useCase: {
      key: u.key, name: u.name, shortName: u.shortName, summary: u.summary, flow: u.flow, admit: u.admit, pages: u.pages,
      hostLabel: u.hostLabel, guestLabel: u.guestLabel, plan: u.plan, observer: Boolean(u.observer), whiteLabel: Boolean(u.whiteLabel),
      copy: { ...u.copy, pay: u.copy.pay ?? {}, shop: u.copy.shop ?? {}, observer: u.copy.observer ?? {}, plan: u.copy.plan ?? {}, demo: u.copy.demo ?? {} },
      session: u.session,
    },
    payments: payments(),
    products: products().products,
    icons,
  };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** JSON that is safe inside <script>: no "</script>", no HTML comment openers, no line separators. */
export const scriptJson = (data: unknown) => JSON.stringify(data)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** index.html (the source file in development, the built one in production) filled in for one page URL. */
export function renderPage(template: string, path: string): { status: number; html: string } {
  const page = matchPage(path);
  const name = appName();
  const t = theme();
  const title = page.title ? `${page.title} · ${name}` : name;
  const head = [
    `<meta name="description" content="${escapeHtml(t.texts.text2 || t.summary)}">`,
    `<style>${themeCss().replace(/</g, '\\3c ')}</style>`,
    `<script>${BOOT_SCRIPT}</script>`,
    `<script type="application/json" id="kit-data">${scriptJson(pageData())}</script>`,
  ].join('\n    ');
  // Replacer functions: the page data may contain "$&" and similar, which a replacement string would expand.
  const html = template.replace('<!--kit-title-->', () => escapeHtml(title)).replace('<!--kit-head-->', () => head);
  return { status: page.status, html };
}
