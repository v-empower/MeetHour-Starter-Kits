// The page frame every page shares: the header (brand, links, the light / dark switch) and the footer, from this
// kit's config. Each page's HTML has the empty <header> and <footer>; frame() fills them.
import { fill, html, icon, show, vars } from './kit.js';

/** Fill the header and footer, and start the light / dark switch. */
export function frame(/** @type {any} */ kit) {
  const t = kit.theme;
  const u = kit.useCase;
  const header = document.querySelector('[data-kit-header]');
  const footer = document.querySelector('[data-kit-footer]');
  // Booking link: use cases with a booking page, and the queue ("Join the queue").
  const bookLink = u.pages.includes('book') || u.flow === 'queue';
  const bookLabel = fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title, vars(kit));

  if (header) {
    show(header, html`<a href="/" class="brand" aria-label="${kit.appName}, home">
        <span class="brand-mark">${t.logo ? html`<img src="${t.logo}" alt="">` : icon(t.icon || 'video', 20)}</span>
        <span class="brand-name">${kit.appName}</span>
      </a>
      <nav class="nav" aria-label="Main">
        <a href="/#how" class="hide-sm">How it works</a>
        ${bookLink ? html`<a href="/book">${bookLabel}</a>` : null}
        <a href="/host">${u.hostLabel}</a>
        <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
      </nav>`);
    themeToggle(/** @type {HTMLButtonElement} */ (header.querySelector('[data-theme-toggle]')));
  }
  if (footer) {
    show(footer, html`<span>© ${new Date().getFullYear()} ${kit.appName}${kit.mode === 'demo' ? ' · Demo mode' : ''}</span>
      ${u.whiteLabel
        // White-label kits name no video provider on their own pages.
        ? html`<span>Photo: Unsplash</span>`
        : html`<span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>`}`);
  }
}

/**
 * The light / dark switch. The choice is kept on this device (localStorage "kit-scheme") and set as data-scheme on
 * <html>, which the theme's CSS follows; with no choice, the system setting decides. (Each page's <head> applies a
 * kept choice before the first paint.)
 */
function themeToggle(/** @type {HTMLButtonElement | null} */ button) {
  if (!button) return;
  let scheme = null;
  try { scheme = localStorage.getItem('kit-scheme'); } catch { /* private mode */ }
  if (scheme !== 'light' && scheme !== 'dark') scheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const paint = () => {
    const label = scheme === 'dark' ? 'Use light mode' : 'Use dark mode';
    button.setAttribute('aria-label', label);
    button.title = label;
    /** @type {HTMLElement} */ (button.firstElementChild).textContent = scheme === 'dark' ? '☀' : '☾';
  };
  paint();
  button.addEventListener('click', () => {
    scheme = scheme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('kit-scheme', scheme); } catch { /* private mode */ }
    document.documentElement.dataset.scheme = scheme;
    paint();
  });
}
