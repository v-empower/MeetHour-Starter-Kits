#!/usr/bin/env node
// The app's name on this computer (the .app bundle, the menu bar, the window title) comes from kit.config.json:
// "appName", else the brand name of a "My brand" kit, else the theme's name from kit/catalog.json. This writes it into
// src-tauri/tauri.kit.conf.json, which `npm run app` and `npm run dist` hand to the Tauri CLI (--config) on top of
// src-tauri/tauri.conf.json. The screens follow the kit server's theme and name once it answers.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => (existsSync(join(root, file)) ? JSON.parse(readFileSync(join(root, file), 'utf8')) : null);

const config = read('kit.config.json');
if (!config) {
  console.error('kit.config.json is missing: make a kit with scripts/create-kit.mjs (or --in-place for this folder) first.');
  process.exit(1);
}
const catalog = read('kit/catalog.json');
const theme = catalog?.themes?.find((t) => t.key === config.theme);
const name = String(config.appName || (config.theme === 'my-brand' && config.brand?.name) || theme?.name || 'Meet Hour Starter Kit')
  .replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Meet Hour Starter Kit';

const out = { productName: name };
writeFileSync(join(root, 'src-tauri', 'tauri.kit.conf.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`App name: ${name} (src-tauri/tauri.kit.conf.json)`);
