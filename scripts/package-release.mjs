#!/usr/bin/env node
// Release archives the portal's download endpoint serves: one <web>-<mobile>.zip per pair (a complete kit with every
// theme and use case inside; the portal writes kit.config.json for the chosen theme and use case), plus manifest.json.
//   node scripts/package-release.mjs [--out out/release]
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.indexOf('--out');
const out = outArg > 0 ? process.argv[outArg + 1] : join(root, 'out/release');
const pairs = [['nextjs', 'react-native'], ['nextjs', 'flutter'], ['laravel', 'react-native'], ['laravel', 'flutter']];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const [web, mobile] of pairs) {
  const dir = join(out, `${web}-${mobile}`);
  execFileSync('node', [join(root, 'scripts/create-kit.mjs'), '--release', '--web', web, '--mobile', mobile, '--out', dir], { stdio: 'inherit' });
  execFileSync('zip', ['-qr', '-X', join(out, `${web}-${mobile}.zip`), '.'], { cwd: dir });
  rmSync(dir, { recursive: true, force: true });
}
const manifest = JSON.parse(readFileSync(join(root, 'catalog/manifest.json'), 'utf8'));
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
cpSync(join(root, 'catalog/kit-catalog.json'), join(out, 'kit-catalog.json'));
console.log(`Release archives in ${out}`);
