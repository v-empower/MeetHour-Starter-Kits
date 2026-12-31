/// <reference types="vitest/config" />
// Vite: the Vue app (vite build → dist/client), the kit server bundle (vite build --ssr server/index.ts → dist/server)
// and the tests (vitest).
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [vue()],
  // The theme photos (public/themes) belong to the app only, not next to the server bundle.
  build: { outDir: 'dist/client', emptyOutDir: true, copyPublicDir: !isSsrBuild },
  // One test file at a time and generous timeouts: CI runs the tests in Docker on a mounted folder, which can be slow.
  test: { environment: 'node', include: ['test/**/*.test.ts'], fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000 },
}));
