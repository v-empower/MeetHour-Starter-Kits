#!/usr/bin/env node
// Coverage: the proof behind every "available" kit. Checks run by scripts/stack.mjs (--record) and the manual ones
// recorded here are kept in coverage/<stack>.json, each with the stack folder's git tree it was run on. From them this
// builds the theme × technology × use case matrix (coverage/README.md says what a proven cell needs).
//   node scripts/coverage.mjs matrix [--json]      counts per stack and in total, cell by cell with --json
//   node scripts/coverage.mjs check                fails when a stack marked "available" has an unproven or stale cell (CI)
//   node scripts/coverage.mjs record <stack> overflow <TOTAL> [--note "pages checked"]
//   node scripts/coverage.mjs record <stack> screenshots --note "looked at: themes, use cases, light/dark, widths"
//   node scripts/coverage.mjs record <stack> matrixTests --note "tests render every theme × use case"   (mobile)
//   node scripts/coverage.mjs record <stack> prejoin ios|android|desktop one_to_one,queue,group,webinar --note "..."  (mobile, desktop)
// Record on committed code: a check run with uncommitted changes in the stack folder does not count.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STACKS, catalog, root } from './create-kit.mjs';

const dir = join(root, 'coverage');
const FLOWS = ['one_to_one', 'queue', 'group', 'webinar'];
const themes = () => [...catalog.themes.map((t) => t.key), 'my-brand'];
const useCases = () => Object.values(catalog.useCases);
const all = () => Object.values(STACKS).flatMap((k) => Object.values(k));
const gitRaw = (...args) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8' }); } catch { return ''; } };
const git = (...args) => gitRaw(...args).trim();

function stackOf(id) {
  const s = all().find((x) => x.id === id);
  if (!s) throw new Error(`Unknown stack ${id}`);
  return s;
}

// Files of a stack folder that do not change what a kit does: its descriptor (status flips) and its README.
const NOT_CODE = new Set(['kit.stack.json', 'kit-stack.json', 'README.md']);
const isCode = (s, path) => !NOT_CODE.has(path.slice(s.dir.length + 1));

const memo = new Map();
const once = (key, fn) => (memo.has(key) ? memo.get(key) : (memo.set(key, fn()), memo.get(key)));

/** A hash of the stack folder's committed code (every file but NOT_CODE), so a later change makes a record stale. */
function codeTree(s) {
  return once(`tree:${s.dir}`, () => codeTreeNow(s));
}
function codeTreeNow(s) {
  const lines = git('ls-tree', '-r', 'HEAD', '--', s.dir).split('\n').filter((l) => l && isCode(s, l.split('\t')[1] ?? ''));
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
}

/** The stack folder's state: its code at HEAD, and whether that code has uncommitted changes. */
function stackState(s) {
  // Porcelain lines are "XY path": parse each line untrimmed (a leading space is part of XY).
  const dirty = gitRaw('status', '--porcelain', '--', s.dir).split('\n').filter(Boolean).some((l) => isCode(s, l.slice(3).trim()));
  return { commit: git('rev-parse', '--short', 'HEAD'), tree: codeTree(s), dirty };
}

export function load(id) {
  const file = join(dir, `${id}.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { stack: id, checks: {} };
}

/** Record check results for a stack (merged: useCases / themes / prejoin are maps that add up). */
export function record(id, results, note) {
  const s = stackOf(id);
  const c = load(id);
  c.kind = s.kind;
  memo.clear();
  const state = { ...stackState(s), date: new Date().toISOString(), ...(note ? { note } : {}) };
  for (const [key, value] of Object.entries(results)) {
    const prev = c.checks[key]?.value;
    const merged = value && typeof value === 'object' && !Array.isArray(value) && prev && typeof prev === 'object' ? { ...prev, ...value } : value;
    c.checks[key] = { value: merged, ...state };
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify(c, null, 2) + '\n');
  if (state.dirty) console.warn(`coverage: ${id} has uncommitted changes in ${s.dir}; this result will count once re-recorded on committed code`);
}

/** Is a recorded check current (same stack tree, recorded on committed code)? */
function fresh(s, check) {
  // (A record from before NOT_CODE holds the folder's git tree: still current while the folder is exactly the same.)
  return Boolean(check) && !check.dirty && (check.tree === codeTree(s) || check.tree === once(`git:${s.dir}`, () => git('rev-parse', `HEAD:${s.dir}`)));
}

/** Why a cell is not proven, or null when it is. */
export function cellGap(s, theme, u) {
  const c = once(`load:${s.id}`, () => load(s.id)).checks;
  const need = (key, ok) => (!c[key] ? `${key}: not recorded` : !fresh(s, c[key]) ? `${key}: stale (stack changed since)` : !ok(c[key].value) ? `${key}: failed` : null);
  const gaps = s.kind === 'web'
    ? [need('ci', (v) => v === true), need('useCases', (v) => v?.[u.key] === true), need('themes', (v) => v?.[theme] === true),
       need('overflow', (v) => v === 0), need('screenshots', (v) => v === true)]
    : s.kind === 'desktop'
      ? [need('ci', (v) => v === true), need('matrixTests', (v) => v === true), need('screenshots', (v) => v === true),
         need('prejoinDesktop', (v) => Array.isArray(v) && v.includes(u.flow))]
      : [need('ci', (v) => v === true), need('matrixTests', (v) => v === true), need('screenshots', (v) => v === true),
         ...(s.os === 'android' ? [] : [need('prejoinIos', (v) => Array.isArray(v) && v.includes(u.flow))]),
         ...(s.os === 'ios' ? [] : [need('prejoinAndroid', (v) => Array.isArray(v) && v.includes(u.flow))])];
  return gaps.find(Boolean) ?? null;
}

export function matrix() {
  const ts = themes();
  const us = useCases();
  // Parked stacks (a documented limit, no kit offered) are not part of the matrix.
  const stacks = all().filter((s) => s.status !== 'parked');
  const out = { themes: ts.length, useCases: us.length, stacks: {}, totals: { cells: 0, proven: 0 } };
  for (const s of stacks) {
    const row = { kind: s.kind, status: s.status, cells: ts.length * us.length, proven: 0, useCases: [], gaps: {} };
    for (const u of us) {
      let all = true;
      for (const t of ts) {
        const gap = cellGap(s, t, u);
        if (gap) { all = false; row.gaps[gap] = (row.gaps[gap] ?? 0) + 1; } else row.proven++;
      }
      if (all) row.useCases.push(u.key);
    }
    out.stacks[s.id] = row;
    out.totals.cells += row.cells;
    out.totals.proven += row.proven;
  }
  const proven = (kind) => Object.entries(out.stacks).filter(([, r]) => r.kind === kind && r.proven === r.cells).map(([id]) => id);
  out.kits = { web: proven('web'), mobile: proven('mobile'), desktop: proven('desktop'),
    combinations: proven('web').length * (proven('mobile').length + proven('desktop').length) * us.length * ts.length };
  return out;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = (name) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
  if (cmd === 'matrix') {
    const m = matrix();
    if (rest.includes('--json')) console.log(JSON.stringify(m, null, 2));
    else {
      console.log(`${m.themes} themes × ${m.useCases} use cases per stack`);
      for (const [id, r] of Object.entries(m.stacks)) {
        const gap = Object.entries(r.gaps).sort((a, b) => b[1] - a[1])[0];
        console.log(`${r.kind.padEnd(7)} ${id.padEnd(16)} ${String(r.status).padEnd(10)} ${String(r.proven).padStart(4)}/${r.cells}${gap ? `  (${gap[0]})` : ''}`);
      }
      console.log(`proven cells ${m.totals.proven}/${m.totals.cells}; complete stacks: web ${m.kits.web.join(', ') || '-'}; mobile ${m.kits.mobile.join(', ') || '-'}; desktop ${m.kits.desktop.join(', ') || '-'}; theme × use case × web × app kits ${m.kits.combinations}`);
    }
  } else if (cmd === 'check') {
    const m = matrix();
    const bad = Object.entries(m.stacks).filter(([, r]) => r.status === 'available' && r.proven !== r.cells);
    for (const [id, r] of bad) console.error(`✗ ${id} is "available" but ${r.cells - r.proven} of ${r.cells} cells are not proven: ${Object.keys(r.gaps).join('; ')}`);
    if (!bad.length) console.log(`✓ every available stack is proven (${m.totals.proven}/${m.totals.cells} cells overall)`);
    process.exit(bad.length ? 1 : 0);
  } else if (cmd === 'record') {
    const [id, key, a, b] = rest;
    const note = opt('note');
    if (key === 'overflow') record(id, { overflow: Number(a) }, note);
    else if (key === 'screenshots' || key === 'matrixTests') record(id, { [key]: true }, note);
    else if (key === 'prejoin') {
      const flows = String(b ?? '').split(',').filter((f) => FLOWS.includes(f));
      const key = { ios: 'prejoinIos', android: 'prejoinAndroid', desktop: 'prejoinDesktop' }[a];
      if (!key || !flows.length) throw new Error('prejoin ios|android|desktop <flows>');
      const prev = load(id).checks[key]?.value ?? [];
      record(id, { [key]: [...new Set([...prev, ...flows])] }, note);
    } else throw new Error('record <stack> overflow|screenshots|matrixTests|prejoin ...');
    console.log(`recorded ${key} for ${id}`);
  } else {
    console.error('Usage: node scripts/coverage.mjs matrix [--json] | check | record <stack> <check> ...');
    process.exit(2);
  }
}
