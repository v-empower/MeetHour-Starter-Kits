// A kit keeps its settings in the kit folder's .env, next to docker-compose.yml (docker compose passes them as
// environment variables). Without Docker (cd web && npm run dev) app.js reads that file too, the way docker compose
// reads it: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line or after a
// space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental).
// Values already set (Docker, the shell) win.
const { existsSync, readFileSync } = require('node:fs');

/**
 * @param {string} contents
 * @returns {Record<string, string>}
 */
function parseEnv(contents) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let line of contents.split(/\r\n|\n|\r/)) {
    line = line.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trimStart();
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(key)) continue;
    out[key] = value(line.slice(eq + 1).trimStart());
  }
  return out;
}

function value(/** @type {string} */ raw) {
  const quote = raw[0];
  if (quote === '"' || quote === "'") {
    const end = raw.indexOf(quote, 1);
    if (end !== -1) {
      const inner = raw.slice(1, end);
      return quote === '"' ? inner.replace(/\\(n|"|\\)/g, (_, c) => (c === 'n' ? '\n' : c)) : inner;
    }
  }
  return raw.replace(/\s+#.*$/, '').trimEnd();
}

/** Add the file's values that are not set yet. */
function loadEnvFile(/** @type {string} */ path) {
  if (!existsSync(path)) return;
  for (const [key, v] of Object.entries(parseEnv(readFileSync(path, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = v;
  }
}

module.exports = { parseEnv, loadEnvFile };
