// The page frame for every page: theme colours (light and dark) from the root loader, the kit styles (the Laravel
// stack's kit.css as it is), the header and footer (components/Shell.tsx), and the themed error and "not found" page.
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useLoaderData, useRouteError, useRouteLoaderData } from 'react-router';
import type { ReactNode } from 'react';
import type { Route } from './+types/root';
import stylesheet from './kit.css?url';
import Shell from './components/Shell';
import { frame } from './.server/pages';
import { pageMeta } from './lib/meta';

export const links: Route.LinksFunction = () => [
  { rel: 'stylesheet', href: stylesheet },
  { rel: 'icon', href: '/favicon.ico' },
];

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches);

export function loader() {
  return frame();
}

// The switch's choice (light / dark), before the page paints.
const BOOT = "try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}";

export function Layout({ children }: { children: ReactNode }) {
  const data = useRouteLoaderData<typeof loader>('root');
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        {data ? <style dangerouslySetInnerHTML={{ __html: data.themeCss }} /> : null}
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Shell frame={useLoaderData<typeof loader>()}><Outlet /></Shell>;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const data = useRouteLoaderData<typeof loader>('root');
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  if (!notFound) console.error(error);
  const card = (
    <div className="page"><div className="wrap">
      <div className="card" style={{ maxWidth: 560 }}>
        <h1 style={{ fontSize: 28 }}>{notFound ? 'This page could not be found' : 'Something went wrong'}</h1>
        <p className="muted">{notFound ? 'The link may be old or mistyped.' : 'Please try again in a moment.'}</p>
        <a className="btn" href="/">Back to home</a>
      </div>
    </div></div>
  );
  return data ? <Shell frame={data}>{card}</Shell> : <main id="main">{card}</main>;
}
