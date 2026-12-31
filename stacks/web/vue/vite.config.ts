/// <reference types="vitest/config" />
// Vite: the Vue app (vite build → dist/client), the kit server bundle (vite build --ssr server/index.ts → dist/server)
// and the tests (vitest).
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

type Handler = (this: unknown, ...args: unknown[]) => unknown;

/**
 * The kit renders Vue in the browser only (the server fills index.html, it does not render Vue), so .vue files are
 * always compiled for the browser: also when the component tests load them in Node.
 */
function browserVue(): Plugin {
  const plugin = vue();
  for (const hook of ['load', 'transform'] as const) {
    const h = plugin[hook] as { handler: Handler } | undefined;
    if (!h?.handler) continue;
    const handler = h.handler;
    h.handler = function (this: unknown, ...args: unknown[]) {
      const last = hook === 'load' ? 1 : 2;
      args[last] = { ...((args[last] as object) ?? {}), ssr: false };
      return handler.apply(this, args);
    };
  }
  return plugin;
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [browserVue()],
  // The theme photos (public/themes) belong to the app only, not next to the server bundle.
  build: { outDir: 'dist/client', emptyOutDir: true, copyPublicDir: !isSsrBuild },
  // One test file at a time and generous timeouts: CI runs the tests in Docker on a mounted folder, which can be slow.
  test: { environment: 'node', include: ['test/**/*.test.ts'], fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000 },
}));
