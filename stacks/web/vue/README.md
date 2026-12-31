# Vue.js web stack (developer notes)

The kit's web app: a **Vue 3 + Vite** single-page app (TypeScript, `<script setup>` components, Vue Router) and a
small **Node.js kit API server** (Express 5, TypeScript) in one folder, on one port (**5173**). The server implements
the whole kit API (`contract/kit-api.md`, 1.1), serves the built app, and answers every page URL with `index.html`
filled in for the kit (theme colours, the light / dark boot script, title, description and the page data), so the
first paint already has the theme and its texts. A kit's root README is generated; these notes are for working on
the stack itself.

## Layout
| Path | What |
|---|---|
| `server/index.ts` | Entry: loads `../.env` (variables already set win), starts the server on `PORT` (5173) |
| `server/app.ts` | Express app: `/api/kit/*`, `/api/webhooks/meethour`, `/api/webhooks/stripe`, the built files, the pages |
| `server/api.ts` | The kit API router (routes, status codes, host cookie / `X-Host-Code`, error mapping) |
| `server/pages.ts` | Page routes, theme tokens and page data written into `index.html` |
| `server/lib/kit.ts` | Theme and use case from `kit.config.json` + `kit/catalog.json`, `.env` |
| `server/lib/service.ts` | The kit API's logic: slots, bookings, waiting room, joining, payments, orders, observer, host, webhooks |
| `server/lib/conference.ts` | Conference UI / Config Settings layering and the host's Meeting settings |
| `server/lib/meethour.ts` | **The Meet Hour client** (REST API v1.2: token, schedule, getjwt, webinars, contacts, recordings, demo token, webhook signature) |
| `server/lib/stripe.ts` | Stripe Checkout over HTTPS and the `Stripe-Signature` check |
| `server/lib/store.ts` | The JSON file store (`data/kit-store.json`, `KIT_STORE_PATH`) |
| `server/lib/theme.ts` | Light and dark theme tokens (the same as the Next.js and mobile kits) |
| `shared/` | Code and types the server and the browser share (text filling, the page data shape) |
| `src/` | The Vue app: `pages/` (home, book, waiting room, visit, host dashboard with the Orders tab, host session and Observe silently, 404), `components/` (frame, icons, light / dark switch, the meeting embed, Meeting settings, `Payment.vue` for paid bookings, `Shop.vue` for products and gifts) |
| `src/components/Meeting.vue` | The meeting embed: the Meet Hour External API script (`join.scriptUrl` + `?apiKey=`, `new MeetHourExternalAPI(...)`, `readyToClose`) |
| `src/kit.css` | The kit styles (the same file as the other web stacks) |
| `test/` | Vitest: logic (`kit.test.ts`), 1.1 features (`features.test.ts`: payments, orders, Stripe, observer, white-label, plans), HTTP routes (`http.test.ts`), component renders (`components.test.ts`) |

`kit/catalog.json`, `kit.config.json` and `public/themes/*.jpg` are written by the generator
(`node scripts/create-kit.mjs --in-place --stack vue`) and are not in git.

## Run
```bash
npm install
npm run dev        # Vite (hot reload) behind the kit API server: http://localhost:5173
npm run build      # dist/client (the app) and dist/server (the server bundle)
npm start          # the built app and the API, as in Docker
```
Docker: `docker compose up` in a generated kit (the `Dockerfile` here builds both parts and runs `node dist/server/index.js`
as a non-root user, with a health check on `/api/kit/health`).

While developing, switch the use case or theme with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo tokens without the
portal: `node scripts/verify/mock-demo-token.mjs 3399` in the kits repository and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

## Test
```bash
npm test           # vitest
npm run typecheck  # vue-tsc (app, server and tests)
```

## Notes
- Meet Hour has no Node.js server SDK and no Vue SDK: the server calls the REST API directly (`server/lib/meethour.ts`)
  and the page embeds the meeting with the External API script, with the same `configOverwrite` /
  `interfaceConfigOverwrite` as the other web stacks.
- The page data is the same for every page (theme, the use case's texts and flow, payments, products, time zone, the
  theme's icons), so moving between pages needs no extra request. Client routes match `server/pages.ts`; anything
  else is a 404 from the server and the Vue 404 page.
- The webhook test (`POST /api/kit/host/webhook-test`) posts to the server's own listening address, never the request's
  Host header.
- Payments: without `STRIPE_SECRET_KEY` bookings and orders are test payments (paid at once, nothing charged); with it,
  Stripe Checkout over HTTPS (`server/lib/stripe.ts`) and the Stripe webhook at `/api/webhooks/stripe`.
- The server logic follows the Next.js stack's `lib/` file by file, so a change there is easy to carry over.
