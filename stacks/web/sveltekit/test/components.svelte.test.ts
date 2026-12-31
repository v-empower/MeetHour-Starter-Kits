// Components in a browser-like DOM (@testing-library/svelte): the shop panel, the home page and the booking form, with
// the data their server load functions give them.
import { render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fill, useCase } from '$lib/server/kit';
import * as pages from '$lib/server/pages';
import Icon from '$lib/components/Icon.svelte';
import Shop from '$lib/components/Shop.svelte';
import Home from '../src/routes/+page.svelte';
import Book from '../src/routes/book/+page.svelte';
import { cleanup, setup } from './helpers';

beforeEach(() => setup());
afterEach(cleanup);

const withFrame = <T extends object>(data: T) => ({ ...pages.frame(), ...data });

describe('Shop', () => {
  it('lists the products with their prices, a quantity and Buy, and says test payments take no money', () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const shop = pages.shop()!;
    render(Shop, { props: { shop } });
    expect(screen.getByRole('heading', { level: 2, name: shop.title })).toBeTruthy();
    expect(screen.getByText(useCase().copy.pay!.test)).toBeTruthy();
    const cards = document.querySelectorAll('[data-product]');
    expect(cards).toHaveLength(shop.products.length);
    const first = within(cards[0] as HTMLElement);
    expect(first.getByRole('heading', { level: 3 }).textContent).toBe(shop.products[0].name);
    expect(first.getByText('$' + (shop.products[0].price / 100).toFixed(2))).toBeTruthy();
    expect(first.getByRole('combobox').querySelectorAll('option')).toHaveLength(10);
    expect(first.getByRole('button', { name: fill(useCase().copy.shop!.buy) }).getAttribute('data-buy')).toBe(shop.products[0].id);
    expect(JSON.parse(document.getElementById('kit-shop')!.textContent!)).toMatchObject({ provider: 'test', copy: { orders: 'Orders' } });
  });

  it('with Stripe there is no test-payment note; a product picture replaces the icon tile', () => {
    process.env.KIT_USE_CASE = 'fundraising';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    const shop = pages.shop()!;
    shop.products[0] = { ...shop.products[0], imageUrl: 'https://cdn.example/p.jpg' };
    const { container } = render(Shop, { props: { shop, compact: true } });
    expect(screen.queryByText(useCase().copy.pay!.test)).toBeNull();
    expect(container.querySelector('section')!.className).toBe('shop-panel card');
    expect(container.querySelector('[data-product] img')!.getAttribute('src')).toBe('https://cdn.example/p.jpg');
  });
});

describe('Icon', () => {
  it('draws the named feather icon, a circle for unknown names, with a label when given', () => {
    const { container } = render(Icon, { props: { name: 'video', size: 18 } });
    expect(container.querySelector('svg.feather-video')!.getAttribute('width')).toBe('18');
    render(Icon, { props: { name: 'no-such-icon', label: 'Status' } });
    expect(screen.getByRole('img', { name: 'Status' }).classList.contains('feather-circle')).toBe(true);
  });
});

describe('pages', () => {
  it('home: hero, call to action and the three steps', () => {
    process.env.KIT_THEME = 'yoga';
    process.env.KIT_USE_CASE = 'classroom';
    const data = withFrame(pages.home());
    render(Home, { props: { data: data as any } });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(data.texts.text1);
    expect(screen.getByRole('link', { name: `${data.cta.label} →` }).getAttribute('href')).toBe('/book');
    for (const [title] of data.steps) expect(screen.getByRole('heading', { level: 3, name: title })).toBeTruthy();
    expect(document.querySelector('.hero')!.getAttribute('style')).toContain('/themes/yoga.jpg');
  });

  it('book: name, e-mail (optional in the queue) and the submit button of the use case', () => {
    process.env.KIT_USE_CASE = 'support';
    const data = withFrame(pages.book());
    render(Book, { props: { data: data as any } });
    expect((screen.getByLabelText(data.labels.name) as HTMLInputElement).required).toBe(true);
    expect((screen.getByLabelText(data.labels.email) as HTMLInputElement).required).toBe(false);
    expect(screen.getByRole('button', { name: data.labels.submit })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(fill(useCase().copy.cta));
  });
});
