// Two kinds of tests: test/server (the kit API's logic and routes, plain Node) and test/nuxt (the pages, rendered by
// Nuxt in the test environment of @nuxt/test-utils for every theme × use case).
import { defineConfig } from 'vitest/config';
import { defineVitestProject } from '@nuxt/test-utils/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'server', environment: 'node', include: ['test/server/**/*.test.ts'] } },
      await defineVitestProject({ test: { name: 'pages', environment: 'nuxt', include: ['test/nuxt/**/*.test.ts'], testTimeout: 120_000 } }),
    ],
  },
});
