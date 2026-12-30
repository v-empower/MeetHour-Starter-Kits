#!/usr/bin/env node
// Stack tool: the same checks locally and in CI, driven by each stack's kit.stack.json.
//   node scripts/stack.mjs list [--kind web|mobile|desktop] [--status available] [--json]
//   node scripts/stack.mjs ci <id> [--android]  web: the descriptor's ci.setup + ci.steps inside ci.image (Docker) on a
//                                               generated web part; mobile/desktop: ci.steps on this machine
//   node scripts/stack.mjs smoke <id> [--use-cases all|a,b] [--host-port 3900] [--mock]
//                                               web: docker compose up a generated kit and run scripts/smoke.mjs for each
//                                               use case (fresh data each time); --mock answers demo tokens locally
//                                               (scripts/verify/mock-demo-token.mjs) so joins return 200
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STACKS, catalog, root, createWebPart, createMobilePart, create } from './create-kit.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const id = argv[1] && !argv[1].startsWith('--') ? argv[1] : undefined;
const rest = argv.slice(id ? 2 : 1);
const flag = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true) : fallback; };
const all = Object.values(STACKS).flatMap((k) => Object.values(k));
const find = (key) => all.find((s) => s.id === key) ?? (() => { throw new Error(`Unknown stack ${key}`); })();
const sh = (command, opts = {}) => execFileSync('sh', ['-c', command], { stdio: 'inherit', ...opts });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (cmd === 'list') {
  const kind = flag('kind');
  const status = flag('status');
  const list = all.filter((s) => (!kind || s.kind === kind) && (!status || s.status === status) && (!flag('checked') || s.status !== 'parked'));
  if (flag('json')) console.log(JSON.stringify(list.map((s) => ({ id: s.id, kind: s.kind, status: s.status, runner: s.ci?.runner ?? 'linux', image: s.ci?.image ?? null, tools: (s.ci?.tools ?? []).join(' '), android: Boolean(s.ci?.android?.length) }))));
  else for (const s of list) console.log(`${s.kind.padEnd(8)} ${s.id.padEnd(16)} ${String(s.status).padEnd(12)} ${s.label}`);
} else if (cmd === 'ci') {
  const s = find(id);
  const dir = mkdtempSync(join(tmpdir(), `kit-ci-${s.id}-`));
  try {
    if (s.kind === 'web') {
      createWebPart({ theme: 'clinic', useCase: 'telehealth', web: s.id, mobile: null, out: dir });
      if (!s.ci?.image) throw new Error(`${s.id}: kit.stack.json has no ci.image`);
      const script = [...(s.ci.setup ?? []), ...s.ci.steps].join(' && ');
      sh(`docker run --rm -v "${join(dir, 'web')}:/app" -w /app ${s.ci.image} sh -c ${JSON.stringify(script)}`);
    } else {
      createMobilePart({ theme: 'clinic', useCase: 'telehealth', web: 'nextjs', mobile: s.id, out: dir });
      const steps = flag('android') ? (s.ci?.android ?? []) : (s.ci?.steps ?? []);
      for (const step of steps) sh(step, { cwd: join(dir, s.kind === 'mobile' ? 'mobile' : '.') });
    }
    console.log(`✓ ci ${s.id}`);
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
    try { sh(`docker compose -p ${project} down -v --remove-orphans`, { cwd: dir, stdio: 'ignore' }); } catch { /* gone */ }
    mock?.kill();
    rmSync(dir, { recursive: true, force: true });
  }
  const failed = results.filter(([, p]) => !p);
  console.log(failed.length ? `\n${failed.length} use case(s) failed: ${failed.map(([u]) => u).join(', ')}` : `\nAll ${results.length} use cases passed on ${s.id}`);
  process.exit(failed.length ? 1 : 0);
} else {
  console.error('Usage: node scripts/stack.mjs list|ci <id>|smoke <id> [options]  (see the top of this file)');
  process.exit(2);
}
