// Vite builds the Vue pages (resources/js/app.js) into public/build; Laravel's @vite in resources/views/app.blade.php
// loads them. `npm run dev` serves them with hot reload next to `php artisan serve`.
import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [
    laravel({ input: 'resources/js/app.js', refresh: true }),
    vue({ template: { transformAssetUrls: { base: null, includeAbsolute: false } } }),
  ],
});
