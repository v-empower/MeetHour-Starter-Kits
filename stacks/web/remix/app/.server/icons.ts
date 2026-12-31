// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons), rendered
// here on the server and handed to the pages as markup (trusted: icon names come from the catalog, never from people).
import feather from 'feather-icons';

const icons = feather.icons as Record<string, feather.FeatherIcon>;

/** <span><svg …></span>, the same markup as the Laravel stack's Icon::svg. */
export function svg(name: string, size = 22, label?: string): string {
  const icon = icons[name] ?? icons.circle;
  const a11y = label
    ? { 'aria-hidden': 'false', focusable: 'false', role: 'img', 'aria-label': label.replace(/[<>&"]/g, '') }
    : { 'aria-hidden': 'true', focusable: 'false' };
  return `<span style="display:inline-flex;line-height:0">${icon.toSvg({ width: size, height: size, ...a11y })}</span>`;
}
