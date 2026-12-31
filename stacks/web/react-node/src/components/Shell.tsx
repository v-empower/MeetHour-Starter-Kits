// Page frame: header with the brand and links, footer with credits.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import Icon from './Icon';
import ThemeToggle from './ThemeToggle';
import { useFill, useKit } from '../kit-data';

export default function Shell({ children }: { children: ReactNode }) {
  const { theme: t, useCase: u, appName: name, mode, year } = useKit();
  const fill = useFill();
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="header">
        <div className="wrap">
          <Link discover="none" to="/" className="brand" aria-label={`${name}, home`}>
            <span className="brand-mark">{t.logo ? <img src={t.logo} alt="" /> : <Icon name={t.icon} size={20} />}</span>
            <span className="brand-name">{name}</span>
          </Link>
          <nav className="nav" aria-label="Main">
            <Link discover="none" to="/#how" className="hide-sm">How it works</Link>
            {u.pages.includes('book') || u.flow === 'queue' ? <Link discover="none" to="/book">{fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)}</Link> : null}
            <Link discover="none" to="/host">{u.hostLabel}</Link>
            <ThemeToggle labels={{ light: 'Use light mode', dark: 'Use dark mode' }} />
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="footer">
        <div className="wrap">
          <span>© {year} {name}{mode === 'demo' ? ' · Demo mode' : ''}</span>
          <span>{u.whiteLabel ? 'Photo: Unsplash' : <>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</>}</span>
        </div>
      </footer>
    </>
  );
}
