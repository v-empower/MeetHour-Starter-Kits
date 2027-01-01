// Feather icons, the set the Meet Hour dashboard themes name (config/branded_themes.php icon / features).
import feather from 'feather-icons';

export default function Icon({ name, size = 22, label }: { name: string; size?: number; label?: string }) {
  const icon = (feather.icons as Record<string, feather.FeatherIcon>)[name] ?? feather.icons.circle;
  const svg = icon.toSvg({ width: size, height: size, 'aria-hidden': label ? 'false' : 'true', focusable: 'false', ...(label ? { role: 'img', 'aria-label': label } : {}) });
  return <span style={{ display: 'inline-flex', lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
