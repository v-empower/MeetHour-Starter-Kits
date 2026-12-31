// An image from the kit server or the web (product photos, a brand logo), loaded the same way as the theme photo
// (src/lib/photo.ts): native HTTP on phones, so plain-http addresses show on Android too. Nothing is shown until it loads.
import { useEffect, useState } from 'react';
import { loadPhoto } from '../lib/photo';

export function Img({ src, className, alt = '' }: { src: string; className?: string; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    loadPhoto(src).then((u) => {
      made = u && u.startsWith('blob:') ? u : null;
      if (live) setUrl(u);
      else if (made) URL.revokeObjectURL(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [src]);
  return url ? <img className={className} src={url} alt={alt} /> : <span className={className} aria-hidden="true" />;
}
