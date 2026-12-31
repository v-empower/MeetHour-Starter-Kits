// The kit's pages. Every page address answers the React app's index.html with, filled in on the server: the theme
// colours (light and dark), the light/dark boot script, the page title and description, the page data (#kit-data) and
// the page itself rendered by React (src/entry-server.tsx), so the first paint already shows the theme and its texts.
// The browser then takes over (src/main.tsx) with the same data.
import { appName, env, mode, theme, useCase, vars } from './lib/kit';
import { payments } from './lib/kit';
import { cssVars, tokens } from './lib/theme';
import { render } from '../src/entry-server';
import type { KitData } from '../src/kit-data';

const ID = '[A-Za-z0-9_-]+';
/** Page addresses and their titles (null = the app name alone). */
const PAGES: [RegExp, string | null][] = [
  [/^\/$/, null],
  [/^\/book$/, 'Book'],
  [new RegExp(`^/visit/${ID}/waiting$`), 'Waiting room'],
  [new RegExp(`^/visit/${ID}$`), 'Video call'],
  [/^\/host$/, 'Host dashboard'],
  [new RegExp(`^/host/session/${ID}$`), 'Host'],
];

export function findPage(path: string): { title: string | null; status: number } {
  const page = PAGES.find(([re]) => re.test(path));
  return page ? { title: page[1], status: 200 } : { title: 'Not found', status: 404 };
}

/** What the pages need: app name, mode, theme, use case and its texts (public: GET /api/kit/config has the same). */
export function kitData(): KitData {
  return {
    appName: appName(), mode: mode(), year: new Date().getFullYear(), timezone: env.timezone,
    hostHint: mode() === 'demo' ? env.hostCode : null, theme: theme(), useCase: useCase(), vars: vars(), payments: payments(),
  };
}

/** Theme tokens as CSS variables: light by default, dark with the system setting, and the switch's choice (data-scheme) over both. */
export function themeCss(): string {
  const { light, dark } = tokens(theme());
  return `:root{${cssVars(light)};color-scheme:light}
@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${cssVars(dark)};color-scheme:dark}}
:root[data-scheme="dark"]{${cssVars(dark)};color-scheme:dark}`;
}

const BOOT = `try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' })[c]!);
/** JSON that is safe inside <script>: no "</script>", no line separators. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** The full HTML of a page for a URL (path + query), from the index.html template. */
export function renderPage(template: string, url: string): { status: number; html: string } {
  const path = url.split(/[?#]/)[0];
  const { title, status } = findPage(path);
  const data = kitData();
  const t = data.theme;
  const head = [
    `<title>${escapeHtml(title ? `${title} · ${data.appName}` : data.appName)}</title>`,
    `<meta name="description" content="${escapeHtml(t.texts.text2 || t.summary)}" />`,
    `<style>${themeCss().replace(/</g, '\\3c ')}</style>`,
    `<script>${BOOT}</script>`,
  ].join('\n    ');
  const html = template
    .replace('<!--kit-head-->', () => head)
    .replace('<!--kit-app-->', () => render(url, data))
    .replace('<!--kit-data-->', () => `<script type="application/json" id="kit-data">${scriptJson(data)}</script>`);
  return { status, html };
}
