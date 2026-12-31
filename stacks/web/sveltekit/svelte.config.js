// SvelteKit with adapter-node: `npm run build` writes build/, `node build` serves the pages and the kit API
// (PORT, default 5173 in the Docker image; HOST 0.0.0.0).
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  compilerOptions: {
    // SvelteKit 2 writes its own root component into .svelte-kit with {@const}, which current Svelte 5 reports as
    // deprecated. That file is not the kit's code: keep the dev and build output quiet about it.
    warningFilter: (warning) => !(warning.code === 'const_tag_deprecated' && warning.filename?.includes('.svelte-kit')),
  },
  kit: {
    adapter: adapter(),
  },
};

export default config;
