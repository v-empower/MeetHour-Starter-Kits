import { defineConfig } from 'vitest/config';

// Tests run without the React Router Vite plugin: loaders, actions and the kit API are called with plain Requests, and
// pages are rendered with React Router's static (server) router (test/helpers.ts).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}'],
    testTimeout: 30_000,
  },
});
