// Every theme (22 + My brand) × every use case (18): the frame and the home page render with the theme's texts, the
// use case's call to action and steps, the shop when it sells, and no Meet Hour line for white-label kits; the booking
// page shows the use case's way to book.
import { flushPromises, mount } from '@vue/test-utils';
import { h } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import KitLayout from '../../resources/js/layouts/KitLayout.vue';
import Book from '../../resources/js/pages/Book.vue';
import Home from '../../resources/js/pages/Home.vue';
import { fill } from '../../resources/js/lib/kit.js';
import { fakeApi, homeProps, themeKeys, useCaseKeys, useKit, vars } from './support.js';

vi.mock('@inertiajs/vue3', () => import('./inertia.js'));

describe('every theme × use case', () => {
  it('has 23 themes and 18 use cases', () => {
    expect(themeKeys).toHaveLength(23);
    expect(useCaseKeys).toHaveLength(18);
  });

  it('renders the home page in the frame for all 414', async () => {
    fakeApi({ 'GET /api/kit/orders/*': { order: null } });
    let checked = 0;
    for (const themeKey of themeKeys) {
      for (const useCaseKey of useCaseKeys) {
        const { t, u, kit } = useKit(themeKey, useCaseKey);
        const props = homeProps(t, u);
        const w = mount({ render: () => h(KitLayout, null, { default: () => h(Home, props) }) });
        const text = w.text();
        const what = `${themeKey} × ${useCaseKey}`;
        expect(w.find('.brand-name').text(), what).toBe(kit.appName);
        expect(w.find('.hero h1').text(), what).toBe(t.texts.text1);
        expect(w.find('.hero').attributes('style'), what).toContain(`/${t.photo}`);
        expect(w.find('.hero .btn').text(), what).toBe(`${fill(u.copy.cta, vars(u))} →`);
        expect(w.find('.hero .btn').attributes('href'), what).toBe(props.cta);
        expect(w.findAll('#how .step-no'), what).toHaveLength(u.copy.steps.length);
        expect(w.findAll('.surface .card'), what).toHaveLength(t.texts.features.length);
        expect(text, what).toContain(t.texts.video_title);
        expect(w.find('[data-shop]').exists(), what).toBe(u.payment?.mode === 'products');
        expect(text.includes('Video meetings by'), what).toBe(!u.whiteLabel);
        expect(w.find('.nav').text(), what).toContain(u.hostLabel);
        w.unmount();
        checked++;
      }
    }
    expect(checked).toBe(23 * 18);
  });

  it('shows each use case\'s way to book', async () => {
    for (const useCaseKey of useCaseKeys) {
      const { u } = useKit('clinic', useCaseKey);
      fakeApi({ 'GET /api/kit/slots*': { slots: [] }, 'GET /api/kit/sessions': { sessions: [] } });
      const w = mount(Book, { props: { flow: u.flow, copy: u.copy.book, heading: 'Book' } });
      await flushPromises();
      expect(w.find('[data-days]').exists(), useCaseKey).toBe(u.flow === 'one_to_one');
      expect(w.find('[data-sessions]').exists(), useCaseKey).toBe(u.flow === 'group' || u.flow === 'webinar');
      expect(w.find('#email').attributes('required') !== undefined, useCaseKey).toBe(u.flow !== 'queue');
      w.unmount();
    }
  });
});
