# Nuxt web stack

The kit's web app and kit API in one Nuxt 4 app (Node.js 22, TypeScript): Vue pages rendered on the server in `app/`,
the kit API as Nitro server routes in `server/`. It implements `contract/kit-api.md` (1.1) and works with every theme
and use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev        # nuxt dev, http://localhost:3000 (PORT to change it)
npm run build      # the production build in .output/
npm start          # node .output/server/index.mjs (PORT, HOST)
npm test           # Vitest: test/server (kit API) and test/nuxt (every page, every theme × use case)
npm run typecheck  # nuxt typecheck (vue-tsc): pages, server routes and shared code
```
The app reads the kit folder's `.env` (`../.env`, the file docker compose uses) and this folder's own `.env`; variables
already set in the environment win. The kit settings keep the contract's names (`MEETHOUR_CLIENT_ID`, `KIT_THEME` ...)
and are read at runtime from `process.env`, not through `runtimeConfig`, so the same `.env` works for every web stack.
Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the
portal: `node scripts/verify/mock-demo-token.mjs 3399` in the starter kits repository and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack nuxt` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`public/themes/`) into this folder first.

## Layout
| Path | What |
|---|---|
| `nuxt.config.ts` | No client bundle (`features.noScripts`, see below), `lang="en"` |
| `app/layouts/default.vue` | The frame: theme colours as CSS variables (light and dark), header, footer |
| `app/pages/` | `index.vue` (home), `book.vue`, `visit/[id]/waiting.vue`, `visit/[id]/index.vue` (the meeting), `host/index.vue` (dashboard), `host/session/[id]/index.vue` (the host's meeting) and `.../observe.vue` (Observe silently) |
| `app/components/` | `ShopPanel.vue` (products and gifts), `KitIcon.vue` (feather icons) |
| `app/composables/useKit.ts` | The pages read the kit from its own API with `useFetch`: `GET /api/kit/config` and `GET /api/kit/products` |
| `app/composables/useKitPage.ts`, `app/utils/pages.ts` | Each page's tab title, its `#kit-data` JSON for the browser scripts and its scripts |
| `app/error.vue` | The themed 404 (and error) page |
| `server/api/kit/[...path].ts` | Every `/api/kit/*` route: turns the Nitro request into a call to `server/utils/router.ts` |
| `server/api/webhooks/meethour.post.ts`, `stripe.post.ts` | Meet Hour (`X-Signature`) and Stripe (`Stripe-Signature`) webhooks, checked on the raw body |
| `server/utils/router.ts` | The kit API's routes, answers and errors (`{ error, message }`), host sign-in (cookie or `X-Host-Code`) |
| `server/utils/service.ts` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `server/utils/meethour.ts` | **The Meet Hour client**: access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `server/utils/stripe.ts` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `server/utils/conference.ts` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `server/utils/kit.ts` | Theme and use case from `kit.config.json` / `.env`, the settings, payments and products |
| `server/utils/store.ts` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `shared/` | Types and pure helpers used by both sides: theme tokens, texts, money, icons |
| `public/css/kit.css`, `public/js/*.js` | Styles and browser scripts, the same files as the Laravel kit's `public/` |
| `test/` | Vitest. `test/server`: the logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, tokens by role, the routes. `test/nuxt` (`@nuxt/test-utils`): every page for every theme × use case |

## Nuxt notes
- **Pages without a client bundle.** The pages are Vue components rendered on the server; in the browser they run the
  kit's plain scripts from `public/js` (booking, waiting room, the meeting embed, the host dashboard, the shop), the
  same files as the other server-rendered kits. `features: { noScripts: 'all' }` tells Nuxt not to send its own
  bundle, so nothing is hydrated and the scripts own those parts of the page. Links are plain `<a>` (full page loads).
  To turn a part into a Vue client component, remove `noScripts` and replace that page's script with the component.
- **The kit API is plain TypeScript.** `server/utils/router.ts` takes a request object and answers one, without Nitro
  or h3, so the tests call it directly and the route file stays a few lines. The modules in `server/utils` import each
  other explicitly (Nitro's auto-imports still work in your own routes).
- Requests to the kit's own API from the pages (`useFetch('/api/kit/config')`) do not leave the server: Nuxt calls the
  route in process.
- `/host/session/<id>/observe` is a 404 for use cases without the silent observer.

## Meet Hour
- REST calls are plain `fetch` calls in `server/utils/meethour.ts`.
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts.
  The role comes from the kit's records (booking token, host code), never from the request body.
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer), loaded by
  `public/js/kit.js`, with `configOverwrite.toolbarButtons` = the join's toolbar. There is no Meet Hour SDK package for
  Vue; `meet-hour-react-web-sdk` is for React.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here: `nuxt build` in a build stage, then only `.output`
(the server with its own dependencies), `kit.config.json` and `kit/` in a `node:22-alpine` image (non-root user, health
check on `/api/kit/health`, listening on `0.0.0.0:3000`). The store is kept in the `kit-data` volume (`/app/data`).
