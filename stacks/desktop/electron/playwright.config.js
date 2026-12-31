// Window tests (Playwright's Electron support): the app against a stand-in kit server (test/e2e/kit-server.mjs).
// SHOT=<folder> also saves screenshots of every screen there (keep that folder outside the repository).
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
});
