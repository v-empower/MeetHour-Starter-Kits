import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HomePage } from './home';
import { provideKit, settle } from '../../testing/kit-context';
import catalog from '../../../kit/catalog.json';

describe('home page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the theme banner, features, the use case steps and its call to action', () => {
    TestBed.configureTestingModule({ imports: [HomePage], providers: [provideRouter([]), provideKit()] });
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const clinic = catalog.themes.find((t) => t.key === 'clinic')!;
    expect(el.querySelector('.hero')?.getAttribute('style')).toContain('/themes/clinic.jpg');
    expect(el.querySelector('.hero .kicker')?.textContent).toBe(clinic.texts.title);
    expect(el.querySelector('.hero h1')?.textContent).toBe(clinic.texts.text1);
    expect(el.querySelector('.demo-ribbon')?.textContent).toContain('Demo mode');
    expect(el.querySelector('.hero .btn')?.getAttribute('href')).toBe('/book');
    expect(el.querySelector('.hero .btn')?.textContent?.trim()).toBe('Book a video visit →');
    expect(el.querySelectorAll('.section.surface .card')).toHaveLength(3);
    expect(el.querySelectorAll('#how .step-no')).toHaveLength(3);
    expect(el.querySelector('#how h3')?.textContent).toBe('Book a visit');
    expect(el.querySelector('.band .cta-row p')?.textContent).toBe(clinic.summary);
    expect(el.querySelector('#shop')).toBeNull();
  });

  it('sends kits without a booking page to the host dashboard and shows the shop for products', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/orders/') ? { order: null } : { products: [{ id: 'p_1', name: 'Mug', description: 'Big', price: 1800, currency: 'USD', imageUrl: '' }] })));
    TestBed.configureTestingModule({ imports: [HomePage], providers: [provideRouter([]), provideKit({ useCase: 'live-shopping' })] });
    const fixture = TestBed.createComponent(HomePage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.hero .btn')?.getAttribute('href')).toBe('/host');
    expect(el.querySelector('#shop section.shop #shop-title')?.textContent).toBe('Shop');
    expect(el.querySelector('#shop .pay-test')?.textContent).toBe('Test payment: no money is taken.');
    expect(el.querySelector('#shop .product h3')?.textContent).toBe('Mug');
    expect(el.querySelector('#shop .product svg.feather-shopping-bag')).toBeTruthy();
    expect(el.querySelector('#shop .product-foot strong')?.textContent).toBe('$18.00');
  });
});
