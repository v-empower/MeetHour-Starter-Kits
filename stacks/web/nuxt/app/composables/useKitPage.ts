// A page's tab title, its data for the browser scripts (#kit-data, the shop's #kit-shop) and its scripts from public/js,
// after js/kit.js (the shared helpers and the light / dark switch). They go at the end of <body>, in this order.
import type { ShopData } from '~/utils/pages';

type BodyScript = { src: string } | { type: 'application/json'; id: string; innerHTML: string };

export function useKitPage(o: { title?: string; data?: unknown; shop?: ShopData | null; scripts?: string[] } = {}) {
  const scripts: BodyScript[] = [];
  if (o.data !== undefined) scripts.push({ type: 'application/json', id: 'kit-data', innerHTML: scriptJson(o.data) });
  if (o.shop) {
    const { copy, pay, provider, vars } = o.shop;
    scripts.push({ type: 'application/json', id: 'kit-shop', innerHTML: scriptJson({ copy, pay, provider, vars }) });
  }
  for (const src of ['js/kit.js', ...(o.shop ? ['js/shop.js'] : []), ...(o.scripts ?? [])]) scripts.push({ src: `/${src}` });
  // Explicit priorities keep this order: the data first, then kit.js, then the page's scripts.
  useHead({ title: o.title, script: scripts.map((s, i) => ({ ...s, tagPosition: 'bodyClose' as const, tagPriority: i + 1 })) });
}
