// Page frame: header with the brand and links, footer with credits.
import Link from 'next/link';
import Icon from './Icon';
import ThemeToggle from './ThemeToggle';
import { appName, fill, mode, theme, useCase } from '@/lib/kit';

export default function Shell({ children }: { children: React.ReactNode }) {
  const t = theme();
  const u = useCase();
  const name = appName();
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="header">
        <div className="wrap">
          <Link href="/" className="brand" aria-label={`${name}, home`}>
            <span className="brand-mark">{t.logo ? <img src={t.logo} alt="" /> : <Icon name={t.icon} size={20} />}</span>
            <span className="brand-name">{name}</span>
          </Link>
          <nav className="nav" aria-label="Main">
            <Link href="/#how" className="hide-sm">How it works</Link>
            {u.pages.includes('book') || u.flow === 'queue' ? <Link href="/book">{fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)}</Link> : null}
            <Link href="/host">{u.hostLabel}</Link>
            <ThemeToggle labels={{ light: 'Use light mode', dark: 'Use dark mode' }} />
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="footer">
        <div className="wrap">
          <span>© {new Date().getFullYear()} {name}{mode() === 'demo' ? ' · Demo mode' : ''}</span>
          <span>{u.whiteLabel ? 'Photo: Unsplash' : <>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</>}</span>
        </div>
      </footer>
    </>
  );
}
