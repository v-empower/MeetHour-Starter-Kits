// The pages, as in server/pages.ts (the server answers each of these URLs with the page data; anything else is 404).
import { createRouter, createWebHistory, type RouterHistory } from 'vue-router';
import HomePage from './pages/HomePage.vue';
import BookPage from './pages/BookPage.vue';
import WaitingPage from './pages/WaitingPage.vue';
import VisitPage from './pages/VisitPage.vue';
import HostPage from './pages/HostPage.vue';
import HostSessionPage from './pages/HostSessionPage.vue';
import NotFoundPage from './pages/NotFoundPage.vue';

const id = ':id([A-Za-z0-9_-]+)';

export function makeRouter(history: RouterHistory = createWebHistory(), appName = '') {
  const router = createRouter({
    history,
    // Links keep the kit's own classes (aria-current="page" still marks the current page).
    linkActiveClass: '',
    linkExactActiveClass: '',
    routes: [
      { path: '/', component: HomePage, meta: { title: '' } },
      { path: '/book', component: BookPage, meta: { title: 'Book' } },
      { path: `/visit/${id}/waiting`, component: WaitingPage, meta: { title: 'Waiting room' } },
      { path: `/visit/${id}`, component: VisitPage, meta: { title: 'Video call' } },
      { path: '/host', component: HostPage, meta: { title: 'Host dashboard' } },
      { path: `/host/session/${id}`, component: HostSessionPage, meta: { title: 'Host' } },
      { path: '/:rest(.*)*', component: NotFoundPage, meta: { title: 'Not found' } },
    ],
    scrollBehavior(to, from, saved) {
      if (saved) return saved;
      if (to.hash) return { el: to.hash };
      if (to.path === from.path) return false; // only the query changed (host dashboard tabs)
      return { top: 0 };
    },
  });
  router.afterEach((to) => {
    const title = String(to.meta.title ?? '');
    if (typeof document !== 'undefined' && appName) document.title = title ? `${title} · ${appName}` : appName;
  });
  return router;
}
