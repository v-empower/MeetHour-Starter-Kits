#!/usr/bin/env node
// The launcher name follows the kit: kit.config.json (appName, or the "My brand" name, or the theme's name from
// kit/catalog.json). Writes it into the iOS Info.plist (CFBundleDisplayName) and the Android strings.xml (app_name).
// Runs after npm install; run it again with `npm run set-app-name` after changing kit.config.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => {
  try {
    return JSON.parse(readFileSync(join(root, file), 'utf8'));
  } catch {
    return null;
  }
};

const kit = read('kit.config.json');
const catalog = read('kit/catalog.json');
if (!kit || !catalog) {
  console.log('set-app-name: no kit.config.json or kit/catalog.json yet, keeping the current app name.');
  process.exit(0);
}
const theme = catalog.themes.find((t) => t.key === (kit.theme || 'clinic')) ?? catalog.themes.find((t) => t.key === 'clinic');
const name = String(kit.appName || (kit.theme === 'my-brand' && kit.brand?.name) || theme?.name || 'Meet Hour Kit').slice(0, 30);
const xml = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const plist = join(root, 'ios/MeetHourKit/Info.plist');
if (existsSync(plist)) {
  const text = readFileSync(plist, 'utf8');
  const next = text.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${xml}$2`);
  if (next !== text) writeFileSync(plist, next);
}
const strings = join(root, 'android/app/src/main/res/values/strings.xml');
if (existsSync(strings)) {
  const text = readFileSync(strings, 'utf8');
  const next = text.replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${xml.replace(/'/g, "\\'")}$2`);
  if (next !== text) writeFileSync(strings, next);
}
console.log(`set-app-name: "${name}"`);
