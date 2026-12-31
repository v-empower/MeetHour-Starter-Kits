#!/usr/bin/env node
// Stack tool: the same checks locally and in CI, driven by each stack's kit.stack.json.
//   node scripts/stack.mjs list [--kind web|mobile|desktop] [--status available] [--json]
//   node scripts/stack.mjs ci <id> [--android]  web: the descriptor's ci.setup + ci.steps inside ci.image (Docker) on a
//                                               generated web part; mobile/desktop: ci.steps on this machine
//   node scripts/stack.mjs smoke <id> [--use-cases all|a,b] [--host-port 3900] [--mock]
//                                               web: docker compose up a generated kit and run scripts/smoke.mjs for each
//                                               use case (fresh data each time); --mock answers demo tokens locally
//                                               (scripts/verify/mock-demo-token.mjs) so joins return 200
//   node scripts/stack.mjs themes <id> [--host-port 3900]
//                                               web: every theme (22 + my-brand) renders: the server resolves it, the home
//                                               page shows its texts, its photo is served
// --record (ci, smoke, themes): write the result into coverage/<id>.json, the proof scripts/coverage.mjs builds the
// theme × technology × use case matrix from (see coverage/README.md).
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STACKS, catalog, root, createWebPart, createMobilePart, create } from './create-kit.mjs';
import { record } from './coverage.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const id = argv[1] && !argv[1].startsWith('--') ? argv[1] : undefined;
const rest = argv.slice(id ? 2 : 1);
const flag = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true) : fallback; };
const all = Object.values(STACKS).flatMap((k) => Object.values(k));
const find = (key) => all.find((s) => s.id === key) ?? (() => { throw new Error(`Unknown stack ${key}`); })();
// LANG: CocoaPods (pod install) stops without a UTF-8 locale.
const sh = (command, opts = {}) => execFileSync('sh', ['-c', command], { stdio: 'inherit', ...opts, env: { LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', ...process.env, ...(opts.env ?? {}) } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (cmd === 'list') {
  const kind = flag('kind');
  const status = flag('status');
  const list = all.filter((s) => (!kind || s.kind === kind) && (!status || s.status === status) && (!flag('checked') || s.status !== 'parked'));
  if (flag('json')) console.log(JSON.stringify(list.map((s) => ({ id: s.id, kind: s.kind, status: s.status, runner: s.ci?.runner ?? 'linux', image: s.ci?.image ?? null, tools: (s.ci?.tools ?? []).join(' '), java: String(s.ci?.java ?? 17), android: Boolean(s.ci?.android?.length) }))));
  else for (const s of list) console.log(`${s.kind.padEnd(8)} ${s.id.padEnd(16)} ${String(s.status).padEnd(12)} ${s.label}`);
} else if (cmd === 'ci') {
  const s = find(id);
  const dir = mkdtempSync(join(tmpdir(), `kit-ci-${s.id}-`));
  try {
    if (s.kind === 'web') {
      createWebPart({ theme: 'clinic', useCase: 'telehealth', web: s.id, mobile: null, out: dir });
      if (!s.ci?.image) throw new Error(`${s.id}: kit.stack.json has no ci.image`);
      const script = [...(s.ci.setup ?? []), ...s.ci.steps].join(' && ');
      // No host shell: the steps run as written inside the container ($VARS expand there, not here).
      execFileSync('docker', ['run', '--rm', '-v', `${join(dir, 'web')}:/app`, '-w', '/app', s.ci.image, 'sh', '-c', script], { stdio: 'inherit' });
    } else {
      createMobilePart({ theme: 'clinic', useCase: 'telehealth', web: 'nextjs', mobile: s.id, out: dir });
      const steps = flag('android') ? (s.ci?.android ?? []) : (s.ci?.steps ?? []);
      for (const step of steps) sh(step, { cwd: join(dir, s.kind) });
    }
    console.log(`✓ ci ${s.id}`);
    if (flag('record')) record(s.id, { [flag('android') ? 'ciAndroid' : 'ci']: true });
  } finally {
    if (!flag('keep')) rmSync(dir, { recursive: true, force: true });
    else console.log(`kept ${dir}`);
  }
} else if (cmd === 'smoke') {
  const s = find(id);
  if (s.kind !== 'web') throw new Error('smoke runs web stacks (they hold the kit API)');
  const useCases = (flag('use-cases', 'all') === 'all' ? Object.keys(catalog.useCases) : String(flag('use-cases')).split(','));
  const hostPort = Number(flag('host-port', s.port));
  const dir = mkdtempSync(join(tmpdir(), `kit-smoke-${s.id}-`));
  const project = `kitsmoke-${s.id}-${process.pid}`;
  let mock = null;
  const results = [];
  try {
    create({ theme: 'clinic', useCase: useCases[0], web: s.id, mobile: 'react-native', out: dir });
    writeFileSync(join(dir, 'docker-compose.override.yml'), `services:\n  web:\n    ports: !override ["${hostPort}:${s.port}"]\n`);
    const baseEnv = readFileSync(join(dir, '.env.example'), 'utf8').replace(/^KIT_PUBLIC_URL=.*$/m, `KIT_PUBLIC_URL=http://localhost:${hostPort}`);
    if (flag('mock')) {
      const mockPort = hostPort + 1000;
      mock = spawn(process.execPath, [join(root, 'scripts/verify/mock-demo-token.mjs'), String(mockPort)], { stdio: 'ignore' });
      await sleep(500);
      writeFileSync(join(dir, '.env.base'), baseEnv.replace(/^MEETHOUR_DEMO_TOKEN_URL=.*$/m, `MEETHOUR_DEMO_TOKEN_URL=http://host.docker.internal:${mockPort}`));
    } else writeFileSync(join(dir, '.env.base'), baseEnv);
    const dc = (args) => sh(`docker compose -p ${project} ${args}`, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    sh(`docker compose -p ${project} build -q`, { cwd: dir });
    for (const uc of useCases) {
      writeFileSync(join(dir, '.env'), readFileSync(join(dir, '.env.base'), 'utf8').replace(/^KIT_USE_CASE=.*$/m, `KIT_USE_CASE=${uc}`));
      dc('down -v --remove-orphans');
      dc('up -d');
      let up = false;
      for (let i = 0; i < 90 && !up; i++) {
        try { up = (await fetch(`http://localhost:${hostPort}/api/kit/health`)).ok; } catch { /* starting */ }
        if (!up) await sleep(1000);
      }
      let passed = false;
      if (up) {
        try { execFileSync(process.execPath, [join(root, 'scripts/smoke.mjs'), `http://localhost:${hostPort}`], { stdio: flag('verbose') ? 'inherit' : 'pipe' }); passed = true; }
        catch (e) { process.stdout.write(String(e.stdout ?? '')); }
      } else {
        sh(`docker compose -p ${project} logs --tail 40`, { cwd: dir });
      }
      results.push([uc, passed]);
      console.log(`${passed ? '✓' : '✗'} ${s.id} × ${uc}${up ? '' : ' (did not start)'}`);
    }
  } finally {
    try { sh(`docker compose -p ${project} down -v --remove-orphans --rmi local`, { cwd: dir, stdio: 'ignore' }); } catch { /* gone */ }
    mock?.kill();
    rmSync(dir, { recursive: true, force: true });
  }
  const failed = results.filter(([, p]) => !p);
  console.log(failed.length ? `\n${failed.length} use case(s) failed: ${failed.map(([u]) => u).join(', ')}` : `\nAll ${results.length} use cases passed on ${s.id}`);
  if (flag('record')) record(s.id, { useCases: Object.fromEntries(results) });
  process.exit(failed.length ? 1 : 0);
} else if (cmd === 'themes') {
  const s = find(id);
  if (s.kind !== 'web') throw new Error('themes runs web stacks (the server resolves the theme)');
  const hostPort = Number(flag('host-port', s.port));
  const dir = mkdtempSync(join(tmpdir(), `kit-themes-${s.id}-`));
  const project = `kitthemes-${s.id}-${process.pid}`;
  const results = [];
  const brand = { KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1f6feb', KIT_BRAND_ACCENT: '#f59e0b', KIT_BRAND_LOGO_URL: '' };
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  try {
    create({ theme: 'clinic', useCase: 'telehealth', web: s.id, mobile: 'react-native', out: dir });
    writeFileSync(join(dir, 'docker-compose.override.yml'), `services:\n  web:\n    ports: !override ["${hostPort}:${s.port}"]\n`);
    const base = readFileSync(join(dir, '.env.example'), 'utf8');
    sh(`docker compose -p ${project} build -q`, { cwd: dir });
    for (const theme of [...catalog.themes.map((t) => t.key), 'my-brand']) {
      let env = base.replace(/^KIT_THEME=.*$/m, `KIT_THEME=${theme}`);
      if (theme === 'my-brand') for (const [k, v] of Object.entries(brand)) env = env.replace(new RegExp(`^${k}=.*$`, 'm'), `${k}=${v}`);
      writeFileSync(join(dir, '.env'), env);
      sh(`docker compose -p ${project} up -d --force-recreate`, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
      let config = null;
      for (let i = 0; i < 90 && !config; i++) {
        try { const r = await fetch(`http://localhost:${hostPort}/api/kit/config`); if (r.ok) config = await r.json(); } catch { /* starting */ }
        if (!config) await sleep(1000);
      }
      let ok = false;
      let why = 'did not start';
      if (config) {
        const html = await (await fetch(`http://localhost:${hostPort}/`, { headers: { Accept: 'text/html' } })).text();
        const t = config.theme;
        const photo = t?.photo ? await fetch(`http://localhost:${hostPort}/${t.photo}`) : null;
        const text = String(t?.texts?.text1 ?? '').slice(0, 24);
        ok = t?.key === theme && (theme !== 'my-brand' || config.appName === brand.KIT_BRAND_NAME || t.name === brand.KIT_BRAND_NAME)
          && Boolean(text) && (html.includes(esc(text)) || html.includes(text)) && photo?.status === 200 && (photo.headers.get('content-type') || '').includes('image');
        why = ok ? '' : `theme=${t?.key} text=${Boolean(text) && html.includes(esc(text))} photo=${photo?.status}`;
      }
      results.push([theme, ok]);
      console.log(`${ok ? '✓' : '✗'} ${s.id} × ${theme}${why ? ` (${why})` : ''}`);
    }
  } finally {
    try { sh(`docker compose -p ${project} down -v --remove-orphans --rmi local`, { cwd: dir, stdio: 'ignore' }); } catch { /* gone */ }
    rmSync(dir, { recursive: true, force: true });
  }
  const failed = results.filter(([, p]) => !p);
  console.log(failed.length ? `\n${failed.length} theme(s) failed: ${failed.map(([t]) => t).join(', ')}` : `\nAll ${results.length} themes render on ${s.id}`);
  if (flag('record')) record(s.id, { themes: Object.fromEntries(results) });
  process.exit(failed.length ? 1 : 0);
} else {
  console.error('Usage: node scripts/stack.mjs list|ci <id>|smoke <id> [options]  (see the top of this file)');
  process.exit(2);
}
