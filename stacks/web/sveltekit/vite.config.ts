import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

const port = Number(process.env.PORT) || 5173;

export default defineConfig({
  plugins: [sveltekit()],
  // npm run dev and npm run preview listen on every address (phones and emulators reach the kit API by your address).
  server: { host: true, port },
  preview: { host: true, port },
  test: {
    projects: [
      // The kit API, the Meet Hour and Stripe clients, and every page rendered on the server (Node).
      {
        extends: './vite.config.ts',
        test: { name: 'server', environment: 'node', include: ['test/**/*.test.ts'], exclude: ['test/**/*.svelte.test.ts'] },
      },
      // Components in a browser-like DOM (@testing-library/svelte).
      {
        extends: './vite.config.ts',
        plugins: [svelteTesting()],
        test: { name: 'components', environment: 'jsdom', include: ['test/**/*.svelte.test.ts'] },
      },
    ],
  },
});
