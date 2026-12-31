// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
// icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
import feather from './icons/feather.json';

const icons = feather as Record<string, string>;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** An inline SVG icon (trusted markup: the name only picks one of the bundled icons). */
export function iconSvg(name: string, size = 22, label?: string): string {
  const key = icons[name] ? name : 'circle';
  const a11y = label != null ? `aria-hidden="false" focusable="false" role="img" aria-label="${esc(label)}"` : 'aria-hidden="true" focusable="false"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
    + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-${esc(key)}" ${a11y}>${icons[key] ?? ''}</svg>`;
  return `<span style="display:inline-flex;line-height:0">${svg}</span>`;
}
