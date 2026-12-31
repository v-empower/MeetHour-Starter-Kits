/// <reference types="vitest" />
// Vite builds the app into dist/ (Capacitor copies it into the iOS and Android projects with `npx cap sync`).
// `npm run dev` serves it in a desktop browser for quick UI work: /api and /themes go to the kit's web app (the same
// address the app uses: kit.config.json apiUrl, else localhost on apiPort), so the browser needs no CORS.
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

function kitServer(): string {
  try {
    const c = JSON.parse(readFileSync(new URL('./kit.config.json', import.meta.url), 'utf8')) as { apiUrl?: string; apiPort?: number };
    if (c.apiUrl && c.apiUrl.trim()) return c.apiUrl.trim().replace(/\/+$/, '');
    return `http://localhost:${c.apiPort || 3000}`;
  } catch {
    return 'http://localhost:3000';
  }
}

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', chunkSizeWarningLimit: 2500 },
  server: {
    port: 8100,
    proxy: { '/api': { target: kitServer(), changeOrigin: true }, '/themes': { target: kitServer(), changeOrigin: true } },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 30000,
  },
});
