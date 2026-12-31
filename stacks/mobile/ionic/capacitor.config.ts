// Capacitor: the native iOS and Android shells around the web app in dist/ (`npm run build && npx cap sync`).
// The app id is fixed (io.meethour.starterkit); the name on the phone comes from kit.config.json (scripts/set-app-name.mjs
// writes it into the native projects after npm install).
import type { CapacitorConfig } from '@capacitor/cli';
import { readFileSync } from 'node:fs';

function appName(): string {
  try {
    const kit = JSON.parse(readFileSync('kit.config.json', 'utf8'));
    const catalog = JSON.parse(readFileSync('kit/catalog.json', 'utf8'));
    const theme = catalog.themes.find((t: { key: string }) => t.key === (kit.theme || 'clinic'));
    return String(kit.appName || (kit.theme === 'my-brand' && kit.brand?.name) || theme?.name || 'Meet Hour Kit').slice(0, 30);
  } catch {
    return 'Meet Hour Kit';
  }
}

const config: CapacitorConfig = {
  appId: 'io.meethour.starterkit',
  appName: appName(),
  webDir: 'dist',
  // The theme photo comes from the kit's web app over plain http while you develop (http://10.0.2.2:<port>).
  // Android 15 draws apps edge to edge: keep the screens clear of the status and navigation bars.
  android: { allowMixedContent: true, adjustMarginsForEdgeToEdge: 'auto' },
  ios: { contentInset: 'never' },
};

export default config;
