// @ts-check
// Astro in server output mode: every page is rendered on request and src/pages/api/** are the kit API endpoints. The
// Node adapter (standalone) builds dist/server/entry.mjs, which serves the pages, the API and public/ on HOST:PORT.
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  server: { host: true, port: Number(process.env.PORT) || 4321 },
  devToolbar: { enabled: false },
  // The only POST routes are the kit API and the webhook receivers, which mobile apps, Meet Hour and Stripe call without
  // an Origin header, so Astro's form origin check is off. They guard themselves: booking and order tokens, the host
  // code (X-Host-Code, or the kit_host cookie, which is SameSite=Lax and so never sent by another site's form) and
  // the webhook signatures.
  security: { checkOrigin: false },
});
