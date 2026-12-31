// Meet Hour starter kit: the pages are Vue 3 components rendered by Inertia. Laravel picks the page and its props
// (app/Http/Controllers/PageController.php); every page sits in the kit's frame (layouts/KitLayout.vue) and calls the
// kit API (/api/kit/*) for live data, the same API the mobile app uses.
import { createApp, h } from 'vue';
import { createInertiaApp } from '@inertiajs/vue3';
import KitLayout from './layouts/KitLayout.vue';

const pages = import.meta.glob('./pages/*.vue', { eager: true });

createInertiaApp({
  resolve: (name) => pages[`./pages/${name}.vue`],
  layout: () => KitLayout,
  // "Book · Clinic"; the home page is just the app name (the same as the server-rendered <title>).
  title: (title, page) => {
    const appName = page?.props?.kit?.appName ?? '';
    return title ? `${title} · ${appName}` : appName;
  },
  setup({ el, App, props, plugin }) {
    createApp({ render: () => h(App, props) }).use(plugin).mount(el);
  },
  progress: { color: 'var(--accent)', delay: 250 },
});
