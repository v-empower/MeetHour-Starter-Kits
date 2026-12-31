# SvelteKit web stack

The kit's web app and kit API in one SvelteKit 2 app (Svelte 5, TypeScript, Node.js 22, adapter-node): `+server.ts`
endpoints are the kit API, `+page.svelte` pages with server `load` functions are the pages. It implements
`contract/kit-api.md` (1.1) and works with every theme and use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev            # vite dev, http://localhost:5173 (PORT to change it)
npm run build          # adapter-node writes build/
PORT=5173 node build   # the built app (adapter-node: PORT defaults to 3000, HOST to 0.0.0.0)
npm test               # Vitest: kit logic, the routes, every page, every theme × use case, components
npm run check          # svelte-check (TypeScript and Svelte)
```
Without Docker the app reads the kit folder's `.env` (`../.env`, the file docker compose uses) after this folder's
own `.env`; variables already set in the environment win. Change the use case or theme while developing with
`KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the portal: `node scripts/verify/mock-demo-token.mjs 3399`
in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack sveltekit` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`static/themes/`) into this folder first.

## Layout
| Path | What |
|---|---|
| `svelte.config.js`, `vite.config.ts` | adapter-node; the dev server on `PORT` (5173); Vitest projects (`server` in Node, `components` in jsdom) |
| `src/routes/api/kit/[...path]/+server.ts` | **The kit API**: every `/api/kit/*` route of the contract in one rest route, errors as `{ error, message }` |
| `src/routes/api/webhooks/meethour/+server.ts`, `.../stripe/+server.ts` | Meet Hour (`X-Signature`) and Stripe (`Stripe-Signature`) webhooks, checked on the raw body |
| `src/routes/+layout.server.ts`, `+layout.svelte` | The page frame: brand, links, theme colours (light and dark), footer; `csr = false` (see below) |
| `src/routes/**/+page.server.ts`, `+page.svelte` | The pages: home, book, waiting room, meeting, host dashboard, the host's and the observer's meeting view |
| `src/routes/+error.svelte` | The themed 404 |
| `src/lib/server/service.ts` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `src/lib/server/meethour.ts` | **The Meet Hour client**: access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/lib/server/stripe.ts` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/lib/server/conference.ts` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `src/lib/server/kit.ts` | Theme and use case from `kit.config.json` / `.env`, settings, payments |
| `src/lib/server/pages.ts` | What each page's `load` gives it (texts, the payment step, the shop, the data the browser scripts read) |
| `src/lib/server/store.ts` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `src/lib/theme.ts`, `fill.ts`, `icon.ts`, `html.ts` | Theme colours as CSS variables, text filling and money, feather icons, the raw `<script>` / `<style>` tags |
| `src/lib/components/` | `Shop.svelte` (the shop panel), `Scripts.svelte` (the page's data and scripts), `Icon.svelte` |
| `static/css/kit.css`, `static/js/*.js` | Styles and browser scripts, the same files as the Laravel kit's `public/`; each page passes its data in `#kit-data` |
| `test/` | Vitest: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, tokens by role, the routes, every page rendered on the server, every theme × use case, and components with @testing-library/svelte |

## Meet Hour
- REST calls are plain `fetch` calls in `src/lib/server/meethour.ts` (Node.js 22 has `fetch` built in).
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts.
  The role comes from the kit's records (booking token, host code), never from the request body.
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer), loaded by
  `static/js/kit.js`, with `configOverwrite.toolbarButtons` = the join's toolbar.

## SvelteKit notes
- Every page is rendered on the server and SvelteKit sends no client-side app (`export const csr = false` in
  `src/routes/+layout.server.ts`). The interactive parts (booking, waiting room, meeting, host dashboard, shop) are the
  plain scripts in `static/js/`, shared with the other server-rendered kits; each page writes its data as
  `<script type="application/json" id="kit-data">` (`Scripts.svelte`). To build those parts as Svelte components
  instead, turn `csr` back on and move the logic of a script into its page.
- The kit API answers JSON only, with `Cache-Control: no-store`. The host sign-in sets the httpOnly, SameSite=Lax
  `kit_host` cookie (`secure` on HTTPS); the mobile app sends `X-Host-Code` instead.
- The host dashboard's webhook test posts a signed event with `event.fetch('/api/webhooks/meethour')`: SvelteKit runs
  the kit's own receiver without leaving the server.
- Behind a proxy that ends HTTPS, set adapter-node's `ORIGIN` (or `PROTOCOL_HEADER` / `HOST_HEADER`) so the app knows
  its public address, or set `KIT_PUBLIC_URL`.
- `npm audit` reports advisories for `@sveltejs/kit` 2.x that are fixed in SvelteKit 3 only: enhanced form
  submissions, prerendered pages, remote functions, and `cookie` < 0.7. The kit uses none of these (no form actions,
  no prerendering, no remote functions; one fixed cookie). Move to SvelteKit 3 when you are ready for its changes.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here (non-root user, health check on `/api/kit/health`,
`NODE_ENV=production`, `node build` on 0.0.0.0:5173). The build is self-contained, so the image holds `build/`, the
catalog and `kit.config.json` without `node_modules`. The store is kept in the `kit-data` volume (`/app/data`).
