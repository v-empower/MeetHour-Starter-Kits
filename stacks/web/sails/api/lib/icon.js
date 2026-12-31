// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
// feather.json holds the SVG bodies of feather-icons 4.29.2 (MIT licence, https://feathericons.com).
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

/** @type {Record<string, string>} */
const icons = JSON.parse(readFileSync(join(__dirname, 'feather.json'), 'utf8'));

const escape = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** The icon's SVG in an inline-flex wrapper (decorative unless it has a label). Trusted markup: never user input. */
function icon(/** @type {string} */ name, size = 22, /** @type {string | null} */ label = null) {
  const key = Object.hasOwn(icons, name) ? name : 'circle';
  const a11y = label != null
    ? `aria-hidden="false" focusable="false" role="img" aria-label="${escape(label)}"`
    : 'aria-hidden="true" focusable="false"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
    + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-${escape(key)}" ${a11y}>${icons[key] ?? ''}</svg>`;
  return `<span style="display:inline-flex;line-height:0">${svg}</span>`;
}

module.exports = { icon };
