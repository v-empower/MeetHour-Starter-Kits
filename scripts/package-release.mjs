#!/usr/bin/env node
// The release the Meet Hour portal's download serves (Developers › Starter kits; portal env STARTER_KITS_RELEASE_URL).
// Release format 2 (from 1.1.0): one archive per stack, because any web stack works with any mobile stack:
//  - web-<id>.zip     web/ + README.md, .env.example, docker-compose.yml, kit.config.json, .gitignore (the kit's root)
//  - mobile-<id>.zip  mobile/
//  - manifest.json    release index, schema 2: stacks (archive, size, sha256, port, run, test, sdk, limits), use cases, themes
//  - kit-catalog.json
// A kit = web-<web>.zip and mobile-<mobile>.zip unzipped into one folder. The portal does that, writes the chosen theme,
// use case and brand into kit.config.json and .env.example, and fills the README's <!-- kit:title/mobile/intro --> blocks.
//   node scripts/package-release.mjs [--out out/release] [--version 1.1.0] [--stacks nextjs,flutter]
// Only stacks with "status": "available" are packaged (or the ones named with --stacks).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { STACKS, catalog, root, createWebPart, createMobilePart } from './create-kit.mjs';
import { matrix } from './coverage.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const out = resolve(arg('out', join(root, 'out/release')));
const portal = JSON.parse(readFileSync(join(root, 'catalog/manifest.json'), 'utf8'));
const version = arg('version', portal.version);
const only = arg('stacks') ? new Set(arg('stacks').split(',')) : null;
const pick = (s) => (only ? only.has(s.id) : s.status === 'available');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const stacks = [];
for (const kind of ['web', 'mobile', 'desktop']) {
  for (const s of Object.values(STACKS[kind]).filter(pick)) {
    const id = `${kind}-${s.id}`;
    const dir = join(out, id);
    if (kind === 'web') createWebPart({ theme: 'clinic', useCase: 'telehealth', web: s.id, mobile: null, out: dir });
    else createMobilePart({ theme: 'clinic', useCase: 'telehealth', web: null, mobile: s.id, out: dir });
    const files = execFileSync('find', ['.', '-type', 'f'], { cwd: dir, encoding: 'utf8' }).split('\n').filter(Boolean).map((f) => f.replace(/^\.\//, '')).sort();
    const archive = `${id}.zip`;
    execFileSync('zip', ['-qr', '-X', join(out, archive), '.'], { cwd: dir });
    rmSync(dir, { recursive: true, force: true });
    const bytes = readFileSync(join(out, archive));
    stacks.push({
      id: s.id, kind, name: s.version ? `${s.label} ${s.version}` : s.label, language: s.language, archive,
      size_bytes: statSync(join(out, archive)).size, sha256: createHash('sha256').update(bytes).digest('hex'), file_count: files.length,
      port: s.port ?? null, run: s.run, test: s.test, sdk: s.sdk ?? null, limits: s.limits ?? [],
      files: files.filter((f) => !f.endsWith('.jpg') && !f.includes('/kit/catalog.json')),
    });
    console.log(`${archive}: ${files.length} files, ${(statSync(join(out, archive)).size / 1e6).toFixed(1)} MB`);
  }
}

const manifest = {
  schema: 2,
  version,
  generated_at: new Date().toISOString(),
  format: 'stacks',
  assemble: 'unzip web-<web>.zip and mobile-<mobile>.zip into one folder; write theme, useCase, stacks and apiPort into kit.config.json (root, web/, mobile/) and KIT_THEME / KIT_USE_CASE / KIT_BRAND_* into .env.example; fill the README.md <!-- kit:title -->, <!-- kit:mobile --> and <!-- kit:intro --> blocks',
  themes: portal.themes.map((t) => ({ id: t.key, group: t.group, default_use_case: t.default_use_case, tagline: t.tagline })),
  use_cases: Object.values(catalog.useCases).map((u) => ({
    id: u.key, name: u.name, summary: u.summary, flow: u.flow, plan: u.plan, status: u.status,
    payment: u.payment, observer: u.observer, white_label: u.whiteLabel,
  })),
  stacks,
  // Proof: theme × stack × use case cells proven by recorded checks (scripts/coverage.mjs, coverage/README.md).
  coverage: (() => { const m = matrix(); return { themes: m.themes, use_cases: m.useCases, totals: m.totals, kits: m.kits,
    stacks: Object.fromEntries(Object.entries(m.stacks).map(([id, r]) => [id, { kind: r.kind, status: r.status, proven: r.proven, cells: r.cells, use_cases: r.useCases }])) }; })(),
  conference: portal.conference,
};
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
cpSync(join(root, 'catalog/kit-catalog.json'), join(out, 'kit-catalog.json'));
console.log(`Release ${version}: ${stacks.length} stack archives in ${out}`);
