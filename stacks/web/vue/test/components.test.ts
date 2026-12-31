// @vitest-environment happy-dom
// The Vue pages render the theme and use case from the page data the server writes (same texts and structure as the
// Next.js kit).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory } from 'vue-router';
import { makeRouter } from '../src/router';
import { KIT } from '../src/kit';
import { pageData } from '../server/pages';
import App from '../src/App.vue';
import HomePage from '../src/pages/HomePage.vue';
import BookPage from '../src/pages/BookPage.vue';
import HostPage from '../src/pages/HostPage.vue';
import WaitingPage from '../src/pages/WaitingPage.vue';
import JoinProblem from '../src/components/JoinProblem.vue';
import ThemeToggle from '../src/components/ThemeToggle.vue';
import Payment from '../src/components/Payment.vue';
import Shop from '../src/components/Shop.vue';
import { theme, useCase } from '../server/lib/kit';

afterEach(() => {
  for (const k of ['KIT_USE_CASE', 'KIT_THEME']) delete process.env[k];
  vi.unstubAllGlobals();
});

async function render(component: any, path = '/') {
  const data = pageData();
  const router = makeRouter(createMemoryHistory(), data.appName);
  router.push(path);
  await router.isReady();
  const wrapper = mount(component, { global: { plugins: [router], provide: { [KIT as symbol]: data } } });
  await flushPromises();
  return { wrapper, data };
}

describe('pages', () => {
  it('home shows the theme photo, texts, feature icons and the use case steps', async () => {
    const { wrapper } = await render(HomePage);
    const t = theme();
    expect(wrapper.find('.hero h1').text()).toBe(t.texts.text1);
    expect(wrapper.find('.hero .kicker').text()).toBe(t.texts.title);
    expect(wrapper.find('.hero').attributes('style')).toContain('/themes/clinic.jpg');
    expect(wrapper.find('.demo-ribbon').exists()).toBe(true);
    expect(wrapper.find('.hero .btn').attributes('href')).toBe('/book');
    expect(wrapper.find('.hero .btn').text()).toBe(`${useCase().copy.cta} →`);
    expect(wrapper.findAll('.surface .card')).toHaveLength(3);
    expect(wrapper.find(`.surface .card svg.feather-${t.featureIcons[0]}`).exists()).toBe(true);
    expect(wrapper.findAll('#how .step-no').map((n) => n.text())).toEqual(['1', '2', '3']);
  });

  it('the frame has the brand, the links and the Meet Hour credit, which white-label kits leave out', async () => {
    let { wrapper } = await render(App);
    expect(wrapper.find('.brand').attributes('aria-label')).toBe('Clinic, home');
    expect(wrapper.find('.nav').text()).toContain(useCase().hostLabel);
    expect(wrapper.find('.nav a[href="/book"]').text()).toBe(useCase().copy.book.title);
    expect(wrapper.find('.footer').text()).toContain('Video meetings by Meet Hour');
    process.env.KIT_USE_CASE = 'white-label';
    ({ wrapper } = await render(App));
    expect(wrapper.find('.footer').text()).not.toContain('Meet Hour');
    expect(wrapper.find('.footer').text()).toContain('Photo: Unsplash');
  });

  it('the queue use case books without a time or session picker', async () => {
    process.env.KIT_USE_CASE = 'support';
    const { wrapper } = await render(BookPage, '/book');
    expect(wrapper.find('form').classes()).not.toContain('layout-2');
    expect(wrapper.find('#slots-title').exists()).toBe(false);
    expect(wrapper.find('#email').attributes('required')).toBeUndefined();
    expect(wrapper.find('h1').text()).toBe(useCase().copy.cta);
  });

  it('the host dashboard asks for the host code, with the demo hint', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'host_auth', message: 'Sign in with the host code.' }), { status: 401 })));
    const { wrapper } = await render(HostPage, '/host');
    expect(wrapper.find('h1').text()).toBe(useCase().copy.host.title);
    expect(wrapper.find('form .muted code:last-child').text()).toBe('demo');
    expect((wrapper.find('#code').element as HTMLInputElement).value).toBe('demo');
  });
});

describe('waiting room', () => {
  it('says in demo mode that the room is made at the first join', async () => {
    const booking = { booking: { id: 'b_1', name: 'Jordan Reyes', status: 'booked', paymentStatus: 'none' }, session: { title: 'Telehealth', startsAt: new Date().toISOString(), durationMin: 30, status: 'scheduled' } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(booking), { status: 200 })));
    const { wrapper } = await render(WaitingPage, '/visit/b_1/waiting?t=tok');
    expect(wrapper.find('.pay-test').text()).toBe(useCase().copy.demo!.booked);
    expect(wrapper.find('.kv').text()).toContain('Jordan Reyes');
    wrapper.unmount();
  });
});

describe('components', () => {
  it('explains a demo meeting that cannot open', () => {
    const wrapper = mount(JoinProblem, { props: { code: 'demo_unavailable', message: 'Demo meetings are not available right now.' } });
    expect(wrapper.find('h1').text()).toBe('Demo meetings are not available right now');
    expect(wrapper.text()).toContain('Client ID, Client Secret');
    expect(mount(JoinProblem, { props: { code: 'too_early', message: 'x' } }).find('h1').text()).toBe('It is a little early');
  });

  it('switches light and dark and keeps the choice on this device', async () => {
    const wrapper = mount(ThemeToggle, { props: { labels: { light: 'Use light mode', dark: 'Use dark mode' } } });
    await flushPromises();
    const before = wrapper.find('button').attributes('aria-label');
    await wrapper.find('button').trigger('click');
    const scheme = document.documentElement.dataset.scheme;
    expect(['light', 'dark']).toContain(scheme);
    expect(localStorage.getItem('kit-scheme')).toBe(scheme);
    expect(wrapper.find('button').attributes('aria-label')).not.toBe(before);
  });
});

describe('payments and the shop (contract 1.1)', () => {
  const pay = { title: 'Payment', button: 'Pay {amount}', test: 'Test payment: no money is taken.', required: 'Please pay to join.', redirect: 'Opening…', paid: 'Paid', unpaid: 'Not paid yet' };

  it('the payment step shows the amount, says a test payment takes no money, and pays', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ booking: { paymentStatus: 'paid' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const wrapper = mount(Payment, { props: { bookingId: 'b_1', token: 'tok', amount: 2500, currency: 'USD', provider: 'test', copy: pay } });
    expect(wrapper.find('.pay-amount strong').text()).toBe('$25.00');
    expect(wrapper.find('.pay-test').text()).toBe('Test payment: no money is taken.');
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(fetch).toHaveBeenCalledWith('/api/kit/bookings/b_1/pay', expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ 'X-Booking-Token': 'tok' }) }));
    expect(wrapper.emitted('paid')).toHaveLength(1);
  });

  it('the shop lists the products and opens the order form for the one picked', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const data = pageData();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ products: data.products }), { status: 200 })));
    const wrapper = mount(Shop, { props: { copy: data.useCase.copy.shop, pay: data.useCase.copy.pay, provider: 'test' }, global: { provide: { [KIT as symbol]: data } } });
    await flushPromises();
    expect(wrapper.findAll('.product')).toHaveLength(data.products.length);
    expect(wrapper.find('.product h3').text()).toBe(data.products[0].name);
    expect(wrapper.find('.product svg.feather-shopping-bag').exists()).toBe(true);
    await wrapper.find('.product .btn').trigger('click');
    expect(wrapper.find('.product').classes()).toContain('picked');
    expect(wrapper.find('form.order-form h3').text()).toContain(data.products[0].name);
    expect(wrapper.find('#o-qty').attributes('max')).toBe('10');
  });
});
