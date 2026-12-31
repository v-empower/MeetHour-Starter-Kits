// Logic tests (Vitest): the kit API client, the main process's token keeping, storage, security rules, theme tokens and
// every theme × use case screen model. The window tests are Playwright's (test/e2e, npm run e2e).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    exclude: ['test/e2e/**', 'node_modules/**'],
    environment: 'node',
  },
});
