// Renders a page on the server (server/html.ts puts it into index.html); the browser then hydrates it (src/main.tsx).
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import App from './App';
import type { KitData } from './kit-data';

export function render(url: string, data: KitData): string {
  return renderToString(
    <StrictMode>
      <StaticRouter location={url}>
        <App data={data} />
      </StaticRouter>
    </StrictMode>,
  );
}
