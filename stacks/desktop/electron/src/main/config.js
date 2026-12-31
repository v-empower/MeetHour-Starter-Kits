// The kit as packaged in the app: kit.config.json (theme, use case, app name, apiUrl / apiPort) and kit/catalog.json
// (the 22 themes and the use cases with their texts), both written by the kit generator (scripts/create-kit.mjs). The
// window uses them only until the kit server's GET /api/kit/config answers.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveApiBase } from '../shared/api.js';
import { resolveKit } from '../shared/kit.js';

function readJson(file) {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
}

/**
 * @param {string} appRoot the folder with package.json (app.getAppPath())
 * @returns {{ config: import('../shared/kit.js').KitConfig, catalog: import('../shared/kit.js').Catalog | null, problem: string | null }}
 */
export function loadBundled(appRoot) {
  const config = readJson(join(appRoot, 'kit.config.json')) ?? {};
  const catalog = readJson(join(appRoot, 'kit', 'catalog.json'));
  const problem = catalog && Array.isArray(catalog.themes) && catalog.useCases
    ? null
    : 'kit/catalog.json is missing. In the starter kits repository run: node scripts/create-kit.mjs --in-place --stack electron';
  return { config, catalog: problem ? null : catalog, problem };
}

/** Where the kit's web app (the kit API) is: kit.config.json "apiUrl", else this computer on "apiPort". */
export function defaultApiBase(config) {
  return resolveApiBase(config.apiUrl, 'desktop', config.apiPort);
}

/** The app's name: kit.config.json "appName", the brand's name (my-brand kits), else the theme's name. */
export function appNameFrom(config, catalog) {
  if (config.appName) return config.appName;
  if (!catalog) return 'Meet Hour Starter Kit';
  return resolveKit(catalog, config).appName;
}
