import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { provideKit } from '../testing/kit-context';

function render(o: Parameters<typeof provideKit>[0] = {}) {
  TestBed.configureTestingModule({ imports: [App], providers: [provideRouter([]), provideKit(o)] });
  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('page frame (header and footer)', () => {
  beforeEach(() => localStorage.removeItem('kit-scheme'));
  it('shows the brand, the links of the use case and the demo footer', () => {
    const el = render();
    expect(el.querySelector('.skip')?.getAttribute('href')).toBe('#main');
    expect(el.querySelector('.brand')?.getAttribute('aria-label')).toBe('Clinic, home');
    expect(el.querySelector('.brand-mark svg.feather-heart')).toBeTruthy();
    const links = [...el.querySelectorAll('.nav a')].map((a) => [a.getAttribute('href'), a.textContent?.trim()]);
    expect(links).toEqual([['/#how', 'How it works'], ['/book', 'Book a video visit'], ['/host', 'Clinician']]);
    expect(el.querySelector('.nav button.icon-btn')?.getAttribute('aria-label')).toMatch(/^Use (dark|light) mode$/);
    expect(el.querySelector('main#main')).toBeTruthy();
    expect(el.querySelector('.footer')?.textContent).toContain('© 2026 Clinic · Demo mode');
    expect(el.querySelector('.footer')?.textContent).toContain('Video meetings by Meet Hour · Photo: Unsplash');
  });

  it('links queue kits to the queue and hides the booking link where there is no booking page', () => {
    let el = render({ useCase: 'support', theme: 'tech' });
    expect([...el.querySelectorAll('.nav a')].map((a) => a.textContent?.trim())).toEqual(['How it works', 'Talk to us now', 'Agent']);
    TestBed.resetTestingModule();
    el = render({ useCase: 'live-shopping' });
    expect(el.querySelector('.nav a[href="/book"]')).toBeNull();
  });

  it('drops the Meet Hour line on white-label kits and the demo label in live mode', () => {
    const el = render({ useCase: 'white-label', mode: 'live' });
    expect(el.querySelector('.footer')?.textContent).not.toContain('Meet Hour');
    expect(el.querySelector('.footer')?.textContent).not.toContain('Demo mode');
    expect(el.querySelector('.footer')?.textContent).toContain('Photo: Unsplash');
  });
});
