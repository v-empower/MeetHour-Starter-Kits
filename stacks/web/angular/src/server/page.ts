// What the server gives Angular to render a page: the kit context (theme, use case, texts, mode ...) that every page
// reads, and the head of the page (theme colours as CSS variables, meta description).
import iconSet from 'feather-icons/dist/icons.json';
import type { KitContext } from '../shared/types';
import { appName, env, mode, payments, theme, useCase, vars } from './kit';
import { themeCss } from './theme';

const feather = iconSet as Record<string, string>;

export interface PageRequestContext {
  kit: KitContext;
  head: { css: string; description: string };
}

/** Feather icon bodies for the icons the theme names (unknown names show a circle, like the other kit stacks). */
function icons(names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, feather[n] ?? feather['circle']]));
}

export function kitContext(): KitContext {
  const t = theme();
  return {
    mode: mode(), appName: appName(), theme: t, useCase: useCase(), vars: vars(), timezone: env.timezone,
    hostCodeHint: mode() === 'demo' ? env.hostCode : null,
    icons: icons([t.icon, ...t.featureIcons, ...t.videoFeatureIcons, 'check', 'video', 'circle', 'shopping-bag', 'heart']),
    payments: payments(), year: new Date().getFullYear(),
  };
}

export function pageRequestContext(): PageRequestContext {
  const t = theme();
  return { kit: kitContext(), head: { css: themeCss(t), description: t.texts.text2 || t.summary } };
}
