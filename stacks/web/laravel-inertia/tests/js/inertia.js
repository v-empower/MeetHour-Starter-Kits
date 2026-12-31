// A stand-in for @inertiajs/vue3 in the tests (vi.mock): the page's shared props, <Link> as a plain link, <Head>, and
// a router that records where the page wanted to go.
import { defineComponent, h, reactive } from 'vue';

export const page = reactive({ props: { kit: {} } });
export const visits = [];

export const usePage = () => page;
export const Link = defineComponent({ props: { href: { type: String, default: '' } }, setup: (props, { slots }) => () => h('a', { href: props.href }, slots.default?.()) });
export const Head = defineComponent({ props: { title: { type: String, default: '' } }, setup: () => () => null });
export const router = {
  visit: (url, options = {}) => visits.push({ url, ...options }),
  replace: (options) => visits.push({ url: options.url, replace: true }),
};
