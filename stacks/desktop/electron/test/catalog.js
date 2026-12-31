// The kit's catalog (kit/catalog.json, written by scripts/create-kit.mjs) for the tests.
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../kit/catalog.json', import.meta.url);
if (!existsSync(file)) throw new Error('kit/catalog.json is missing: run node scripts/create-kit.mjs --in-place --stack electron in the starter kits repository.');

/** @type {import('../src/shared/kit.js').Catalog} */
export const catalog = JSON.parse(readFileSync(file, 'utf8'));
