// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
import feather from 'feather-icons';

/** The icon's SVG (decorative unless it has a label). Trusted markup: never user input. */
export function featherSvg(name: string, size = 22, label?: string): string {
  const icons = feather.icons as Record<string, feather.FeatherIcon>;
  const icon = Object.hasOwn(icons, name) ? icons[name]! : icons.circle!;
  const a11y = label != null ? { 'aria-hidden': 'false', focusable: 'false', role: 'img', 'aria-label': label } : { 'aria-hidden': 'true', focusable: 'false' };
  return icon.toSvg({ width: size, height: size, ...a11y });
}

/** The SVG in its inline-flex wrapper, as markup (the browser scripts get icons this way in the page data). */
export function featherIcon(name: string, size = 22, label?: string): string {
  return `<span style="display:inline-flex;line-height:0">${featherSvg(name, size, label)}</span>`;
}
