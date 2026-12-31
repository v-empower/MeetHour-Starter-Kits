// Unknown page (the server answers it with status 404).
import Shell from '../components/Shell';
import { usePageTitle } from '../kit-data';

export default function NotFound() {
  usePageTitle('Not found');
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <div className="card" style={{ maxWidth: 560 }}>
          <h1 style={{ fontSize: 28 }}>This page could not be found</h1>
          <p className="muted">The link may be old or mistyped.</p>
          <a className="btn" href="/">Back to home</a>
        </div>
      </div></div>
    </Shell>
  );
}
