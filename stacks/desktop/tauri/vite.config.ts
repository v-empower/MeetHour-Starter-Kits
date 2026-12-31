// The app's front end: plain TypeScript and the web kit's stylesheet, built into dist/ (Tauri embeds it in the app).
// `npm run dev` serves it on the port tauri.conf.json's devUrl names, for `npm run app` (tauri dev).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // WKWebView on macOS 11 and later.
    target: 'safari15',
    // No inline scripts or styles: the app's Content Security Policy allows files of the app only.
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
  },
});
