// Window tests: the real app window (WKWebView on macOS), driven through the app's test-only control port (feature
// `e2e`, see src-tauri/src/e2e.rs and e2e/app.ts). Playwright is the test runner; it starts no browser. Build the app
// first: `npm run e2e:build`. The kit server is e2e/kit-server.mjs.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'test-results',
});
