// The stack templates: every stack describes itself in stacks/<kind>/<id>/kit-stack.json (label, port, where the
// catalog and photos go, the Docker data folder, README commands). A folder without one is not offered
// (stacks/mobile/expo). Used by create-kit.mjs and package-release.mjs.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function discoverStacks() {
  const out = { web: {}, mobile: {} };
  for (const kind of Object.keys(out)) {
    const base = join(root, 'stacks', kind);
    if (!existsSync(base)) continue;
    for (const id of readdirSync(base).sort()) {
      const file = join(base, id, 'kit-stack.json');
      if (!existsSync(file)) continue;
      let def;
      try {
        def = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        console.warn(`Skipping stacks/${kind}/${id}: kit-stack.json is not valid JSON (${e.message})`);
        continue;
      }
      if (def.id !== id || def.kind !== kind) {
        console.warn(`Skipping stacks/${kind}/${id}: kit-stack.json must say "id": "${id}", "kind": "${kind}"`);
        continue;
      }
      out[kind][id] = { kitDir: 'kit', dataPath: '/app/data', skip: [], ...def, dir: `stacks/${kind}/${id}` };
    }
  }
  return out;
}
