// Vitest: the page logic and the Vue pages (tests/js), rendered in happy-dom with the kit's catalog (kit/catalog.json).
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'happy-dom',
    environmentOptions: { happyDOM: { url: 'http://localhost:8000/' } },
    include: ['tests/js/**/*.test.js'],
  },
});
