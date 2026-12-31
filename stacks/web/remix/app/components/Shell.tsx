// Page frame: header with the brand and links, footer with credits (no "Video meetings by Meet Hour" line for
// white-label kits).
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Frame } from '../.server/pages';
import ThemeToggle from './ThemeToggle';

export default function Shell({ frame, children }: { frame: Frame; children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="header">
        <div className="wrap">
          <Link to="/" className="brand" aria-label={`${frame.appName}, home`}>
            {frame.logo ? <span className="brand-mark"><img src={frame.logo} alt="" /></span>
              : <span className="brand-mark" dangerouslySetInnerHTML={{ __html: frame.icon }} />}
            <span className="brand-name">{frame.appName}</span>
          </Link>
          <nav className="nav" aria-label="Main">
            <Link to="/#how" className="hide-sm">How it works</Link>
            {frame.bookLink ? <Link to="/book">{frame.bookLabel}</Link> : null}
            <Link to="/host">{frame.hostLabel}</Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="footer">
        <div className="wrap">
          <span>{`© ${frame.year} ${frame.appName}${frame.mode === 'demo' ? ' · Demo mode' : ''}`}</span>
          {frame.whiteLabel ? <span>Photo: Unsplash</span>
            : <span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>}
        </div>
      </footer>
    </>
  );
}
