// electron-builder settings for the macOS app: npm run dist (DMG + zip) or npm run dist:dir (the .app only).
// The app's name comes from kit.config.json (appName, the brand's name for my-brand kits, else the theme's name).
// Unsigned by default; to sign and notarise, set CSC_LINK / CSC_KEY_PASSWORD (or a Developer ID certificate in the
// keychain) and APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID, then set mac.notarize to true (see README.md).
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const read = (file) => (existsSync(join(__dirname, file)) ? JSON.parse(readFileSync(join(__dirname, file), 'utf8')) : null);
const config = read('kit.config.json') ?? {};
const catalog = read('kit/catalog.json');

function appName() {
  if (config.appName) return config.appName;
  if (config.theme === 'my-brand' && config.brand && config.brand.name) return config.brand.name;
  const theme = catalog && catalog.themes.find((t) => t.key === (config.theme || 'clinic'));
  return (theme && theme.name) || 'Meet Hour Starter Kit';
}

// A file name without characters macOS or the DMG tools dislike.
const productName = appName().replace(/[\\/:*?"<>|]/g, '-').trim() || 'Meet Hour Starter Kit';

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'io.meethour.starterkit',
  productName,
  copyright: `© ${new Date().getFullYear()} ${productName}`,
  directories: { output: 'dist', buildResources: 'resources' },
  files: ['package.json', 'kit.config.json', 'kit/**/*', 'src/main/**/*', 'src/preload/**/*', 'src/renderer/**/*', 'src/shared/**/*'],
  asar: true,
  mac: {
    category: 'public.app-category.business',
    target: [{ target: 'dmg' }, { target: 'zip' }],
    hardenedRuntime: true,
    entitlements: 'resources/entitlements.mac.plist',
    entitlementsInherit: 'resources/entitlements.mac.plist',
    // Unsigned unless a Developer ID certificate is configured (CSC_LINK or the keychain).
    identity: process.env.CSC_LINK || process.env.CSC_NAME ? undefined : null,
    notarize: false,
    extendInfo: {
      NSCameraUsageDescription: 'The camera is used in your video meetings.',
      NSMicrophoneUsageDescription: 'The microphone is used in your video meetings.',
      NSAudioCaptureUsageDescription: 'Audio from your computer can be shared in your video meetings.',
    },
  },
  dmg: { title: productName },
};
