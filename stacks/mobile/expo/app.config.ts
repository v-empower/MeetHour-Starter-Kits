/// <reference types="node" />
// App configuration. The name and colours come from the kit's theme (kit.config.json + kit/catalog.json, written by the
// kit generator), so a "Dental" kit installs as "Dental" with the dental colours.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

interface KitFile {
  theme?: string;
  appName?: string;
  apiUrl?: string;
  brand?: { name?: string; colors?: { primary?: string; dark?: string } };
}
interface CatalogFile { themes: { key: string; name: string; colors: { primary: string; dark: string } }[] }

function readJson<T>(root: string, file: string): T | null {
  try {
    return JSON.parse(readFileSync(join(root, file), 'utf8')) as T;
  } catch {
    return null;
  }
}

export default ({ config, projectRoot }: ConfigContext & { projectRoot?: string }): ExpoConfig => {
  const root = projectRoot ?? process.cwd();
  const kit = readJson<KitFile>(root, 'kit.config.json') ?? {};
  const catalog = readJson<CatalogFile>(root, 'kit/catalog.json');
  const theme = catalog?.themes.find((t) => t.key === (kit.theme || 'clinic')) ?? catalog?.themes.find((t) => t.key === 'clinic');
  const brand = kit.theme === 'my-brand' ? kit.brand : undefined;
  const name = (kit.appName || brand?.name || theme?.name || 'Meet Hour Kit').slice(0, 30);
  const dark = brand?.colors?.dark || theme?.colors.dark || '#0f172a';

  return {
    ...config,
    name,
    slug: 'meethour-starter-kit',
    scheme: 'meethourkit',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    backgroundColor: '#ffffff',
    ios: {
      bundleIdentifier: 'io.meethour.starterkit',
      supportsTablet: true,
    },
    android: {
      package: 'io.meethour.starterkit',
      allowBackup: false,
      adaptiveIcon: {
        backgroundColor: dark,
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      'expo-router',
      ['expo-secure-store', { faceIDPermission: false }],
      './plugins/with-meethour',
    ],
    extra: {
      // Kit API base URL for phones (your computer's address). Empty: localhost on the iOS Simulator, 10.0.2.2 on the
      // Android emulator. EXPO_PUBLIC_KIT_API_URL overrides both.
      apiUrl: process.env.EXPO_PUBLIC_KIT_API_URL || kit.apiUrl || '',
    },
  };
};
