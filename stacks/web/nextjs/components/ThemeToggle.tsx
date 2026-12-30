'use client';
// Light / dark switch. The choice is kept on this device; with none, the system setting decides.
import { useEffect, useState } from 'react';

export default function ThemeToggle({ labels }: { labels: { light: string; dark: string } }) {
  const [scheme, setScheme] = useState<'light' | 'dark' | null>(null);
  useEffect(() => {
    const saved = localStorage.getItem('kit-scheme') as 'light' | 'dark' | null;
    setScheme(saved ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  }, []);
  const toggle = () => {
    const next = scheme === 'dark' ? 'light' : 'dark';
    setScheme(next);
    localStorage.setItem('kit-scheme', next);
    document.documentElement.dataset.scheme = next;
  };
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={scheme === 'dark' ? labels.light : labels.dark} title={scheme === 'dark' ? labels.light : labels.dark}>
      <span aria-hidden="true">{scheme === 'dark' ? '☀' : '☾'}</span>
    </button>
  );
}
