// Vitest with Astro's Vite setup, so tests can render the .astro pages with Astro's container API.
import { getViteConfig } from 'astro/config';

export default getViteConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // The tests share one JSON store file per test and change process.env: one file at a time.
    fileParallelism: false,
  },
});
