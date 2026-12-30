import type { Metadata, Viewport } from 'next';
import './globals.css';
import { appName, theme } from '@/lib/kit';
import { cssVars, tokens } from '@/lib/theme';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = theme();
  return { title: { default: appName(), template: `%s · ${appName()}` }, description: t.texts.text2 || t.summary };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const { light, dark } = tokens(theme());
  // Light by default, dark with the system setting, and the switch's choice (data-scheme) over both.
  const css = `:root{${cssVars(light)};color-scheme:light}
@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){${cssVars(dark)};color-scheme:dark}}
:root[data-scheme="dark"]{${cssVars(dark)};color-scheme:dark}`;
  const boot = `try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}`;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: css }} />
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
