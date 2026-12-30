#!/usr/bin/env node
// The release the Meet Hour portal's download serves (Developers › Starter kits; portal env STARTER_KITS_RELEASE_URL):
//  - one archive per use case × web × mobile: <use_case>-<web>-<mobile>.zip, a complete kit with every theme inside
//    (the portal writes the chosen theme into kit.config.json and .env.example: KIT_THEME, KIT_BRAND_*, KIT_USE_CASE);
//  - manifest.json: a release index (use cases, stacks, kits with archive, size, sha256, files, run);
//  - kit-catalog.json.
// Every stack the portal lists as available must have a template here (stacks/<kind>/<id>/kit-stack.json).
//   node scripts/package-release.mjs [--out out/release] [--version 1.1.0] [--web angular,vue] [--mobile ios-swift]
//   (--web / --mobile: package only those stacks, for a quick local check)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { discoverStacks, root } from './stacks.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const out = resolve(arg('out', join(root, 'out/release')));
const portal = JSON.parse(readFileSync(join(root, 'catalog/manifest.json'), 'utf8'));
const version = arg('version', portal.version);
const stacks = Object.fromEntries(portal.stacks.map((s) => [s.key, s]));
const templates = discoverStacks();
const only = (name) => (arg(name) ? new Set(arg(name).split(',')) : null);
const onlyWeb = only('web');
const onlyMobile = only('mobile');

const missing = portal.kits.flatMap((k) => [...k.web.filter((w) => !templates.web[w]), ...k.mobile.filter((m) => !templates.mobile[m])]);
if (missing.length) {
  console.error(`The portal manifest lists stacks without a template: ${[...new Set(missing)].join(', ')}`);
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const kits = [];
for (const kit of portal.kits) {
  const theme = (portal.themes.find((t) => t.preferred_use_case === kit.use_case) ?? portal.themes.find((t) => t.default_use_case === kit.use_case))?.key ?? 'clinic';
  for (const web of kit.web.filter((w) => !onlyWeb || onlyWeb.has(w))) for (const mobile of kit.mobile.filter((m) => !onlyMobile || onlyMobile.has(m))) {
    const id = `${kit.use_case}-${web}-${mobile}`;
    const dir = join(out, id);
    execFileSync('node', [join(root, 'scripts/create-kit.mjs'), '--theme', theme, '--use-case', kit.use_case, '--web', web, '--mobile', mobile, '--out', dir], { stdio: 'inherit' });
    const files = execFileSync('find', ['.', '-type', 'f'], { cwd: dir, encoding: 'utf8' }).split('\n').filter(Boolean).map((f) => f.replace(/^\.\//, '')).sort();
    const archive = `${id}.zip`;
    execFileSync('zip', ['-qr', '-X', join(out, archive), '.'], { cwd: dir });
    rmSync(dir, { recursive: true, force: true });
    const bytes = readFileSync(join(out, archive));
    kits.push({
      id, use_case: kit.use_case, web, mobile, archive, join_flow: kit.join_flow ?? 'app_user',
      size_bytes: statSync(join(out, archive)).size,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      file_count: files.length,
      files: files.filter((f) => !f.includes('/themes/') && !f.endsWith('.jpg')),
      run: { web: stacks[web].dev ?? templates.web[web].readme?.dev ?? [], mobile: stacks[mobile].run ?? [], docker: 'docker compose up' },
    });
  }
}

// Release index (schema 1): what each archive holds, with its checksum.
const studio = {
  schema: 1,
  version,
  generated_at: new Date().toISOString(),
  themes: portal.themes.map((t) => ({ id: t.key, group: t.group, default_use_case: t.default_use_case, tagline: t.tagline })),
  use_cases: portal.use_cases.map((u) => ({
    id: u.key, name: u.name, summary: u.summary, icon: u.emoji, plan: u.plan, status: u.status,
    pages: u.pages.map((p) => ({ id: p.key, label: p.name, default: p.default, plan: p.plan_badge ?? null })),
    conference: u.conference,
  })),
  stacks: Object.fromEntries(['web', 'mobile', 'desktop'].map((kind) => [kind, portal.stacks.filter((s) => s.kind === kind).map((s) => ({
    id: s.key, name: s.version ? `${s.name} ${s.version}`.replace(/ Expo SDK/, ' · Expo SDK') : s.name, language: s.language,
    available: s.status === 'available', batch: s.batch, sdk: s.sdk,
  }))])),
  conference: portal.conference,
  kits,
};
writeFileSync(join(out, 'manifest.json'), JSON.stringify(studio, null, 2) + '\n');
cpSync(join(root, 'catalog/kit-catalog.json'), join(out, 'kit-catalog.json'));
console.log(`Release ${version}: ${kits.length} kits in ${out}`);
