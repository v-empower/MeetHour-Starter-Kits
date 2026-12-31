// SvelteKit with adapter-node: `npm run build` writes build/, `node build` serves the pages and the kit API
// (PORT, default 5173 in the Docker image; HOST 0.0.0.0).
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter(),
  },
};

export default config;
