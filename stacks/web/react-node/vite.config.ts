// vite build: the React app → dist/client (public/, with the theme photos, is copied there).
// vite build --ssr server/index.ts: the Node server (kit API + pages) → dist/server; packages stay in node_modules.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  build: isSsrBuild
    ? { outDir: 'dist/server', emptyOutDir: true, copyPublicDir: false, target: 'node22', rollupOptions: { output: { chunkFileNames: '[name]-[hash].js' } } }
    : { outDir: 'dist/client', emptyOutDir: true },
}));
