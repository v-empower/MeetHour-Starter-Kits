// Light / dark switch. The choice is kept on this device; with none, the system setting decides.
import { useEffect, useState } from 'react';

export default function ThemeToggle() {
  const [scheme, setScheme] = useState<'light' | 'dark' | null>(null);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('kit-scheme'); } catch { /* private mode */ }
    setScheme(saved === 'light' || saved === 'dark' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }, []);
  const toggle = () => {
    const next = scheme === 'dark' ? 'light' : 'dark';
    setScheme(next);
    try { localStorage.setItem('kit-scheme', next); } catch { /* private mode */ }
    document.documentElement.dataset.scheme = next;
  };
  const label = scheme === 'dark' ? 'Use light mode' : 'Use dark mode';
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={label} title={label}>
      <span aria-hidden="true">{scheme === 'dark' ? '☀' : '☾'}</span>
    </button>
  );
}
