// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
// feather.json holds the SVG bodies of feather-icons 4.29.2 (MIT licence, https://feathericons.com).
import icons from './feather.json';

const set = icons as Record<string, string>;
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** The icon's SVG in an inline-flex wrapper (decorative unless it has a label). Trusted markup: never user input. */
export function icon(name: string, size = 22, label: string | null = null): string {
  const key = Object.hasOwn(set, name) ? name : 'circle';
  const a11y = label != null
    ? `aria-hidden="false" focusable="false" role="img" aria-label="${escape(label)}"`
    : 'aria-hidden="true" focusable="false"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
    + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-${escape(key)}" ${a11y}>${set[key] ?? ''}</svg>`;
  return `<span style="display:inline-flex;line-height:0">${svg}</span>`;
}
