// The Vue app: starts from the page data the server wrote into index.html, then talks to the kit API.
import { createApp } from 'vue';
import App from './App.vue';
import { makeRouter } from './router';
import { KIT, readPageData } from './kit';
import './kit.css';

const kit = readPageData();
const router = makeRouter(undefined, kit.appName);
const app = createApp(App).provide(KIT, kit).use(router);
router.isReady().then(() => app.mount('#app'));
