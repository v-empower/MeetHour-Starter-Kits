#!/usr/bin/env node
// Builds catalog/kit-catalog.json, the one file every kit app reads (themes + use cases with their UI copy), from:
//   catalog/manifest.json       the portal's starter kits manifest (php artisan starter-kits:manifest), the 22 dashboard themes
//   catalog/use-case-texts.json kit UI copy per flow, with per use case overrides
// Usage: node scripts/build-catalog.mjs [--check]   (--check fails when kit-catalog.json is out of date, for CI)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'catalog/manifest.json'), 'utf8'));
const texts = JSON.parse(readFileSync(join(root, 'catalog/use-case-texts.json'), 'utf8'));

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = isObj(v) && isObj(a?.[k]) ? merge(a[k], v) : v;
  return out;
};

const themes = manifest.themes.map((t) => ({
  key: t.key,
  name: t.name,
  group: t.group,
  summary: t.summary,
  tagline: t.tagline,
  icon: t.icon,
  colors: t.colors,
  sections: t.sections,
  photo: `themes/${t.key}.jpg`,
  defaultUseCase: t.default_use_case,
  texts: t.texts,
  featureIcons: t.feature_icons,
  videoFeatureIcons: t.videofeature_icons,
}));

const useCases = {};
for (const u of manifest.use_cases) {
  const copy = merge(merge(texts.common ?? {}, texts.flows[u.flow] ?? {}), texts.use_cases[u.key] ?? {});
  useCases[u.key] = {
    key: u.key,
    name: u.name,
    shortName: u.short_name,
    summary: u.summary,
    status: u.status,
    plan: u.plan,
    flow: u.flow,
    hostLabel: u.host_label,
    guestLabel: u.guest_label,
    pages: u.pages.map((p) => p.key),
    // admit: the guest waits until the host lets them in (waiting room); otherwise people join at the start time.
    admit: copy.waitingRoom ?? u.flow === 'queue',
    copy: { cta: copy.cta, steps: copy.steps, book: copy.book, waiting: copy.waiting, visit: copy.visit, host: copy.host,
      pay: copy.pay, shop: copy.shop, observer: copy.observer, plan: copy.plan, demo: copy.demo },
    session: copy.session,
    // Features (contract/kit-api.md "Use case features"): payments, products, silent observer, white-label.
    payment: copy.payment ?? null,
    products: copy.products ?? [],
    observer: Boolean(texts.use_cases[u.key]?.silentObserver),
    whiteLabel: Boolean(texts.use_cases[u.key]?.whiteLabel),
    // Conference UI Settings (toolbar, ui) and Config Settings (config) preset, and Schedule Meeting options.
    conference: u.conference,
  };
}

const conference = {
  toolbar: manifest.conference.toolbar,
  configOptions: manifest.conference.config_options,
  uiKeys: manifest.conference.ui_keys,
};
const catalog = { schema: 'meethour-kit-catalog/1', version: manifest.version, themes, useCases, conference };
const json = JSON.stringify(catalog, null, 2) + '\n';
const target = join(root, 'catalog/kit-catalog.json');
if (process.argv.includes('--check')) {
  if (!existsSync(target) || readFileSync(target, 'utf8') !== json) {
    console.error('catalog/kit-catalog.json is out of date: run node scripts/build-catalog.mjs');
    process.exit(1);
  }
  console.log('kit-catalog.json is up to date');
} else {
  writeFileSync(target, json);
  console.log(`kit-catalog.json: ${themes.length} themes, ${Object.keys(useCases).length} use cases`);
}
