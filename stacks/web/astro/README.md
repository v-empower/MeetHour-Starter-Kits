# Astro web stack (developer notes)

The Astro web part of a Meet Hour starter kit: server-rendered `.astro` pages (ported from the Laravel stack's Blade
views), the kit API ([`contract/kit-api.md`](../../../contract/kit-api.md), contract **1.1**) as Astro API endpoints,
and the Meet Hour and Stripe calls. Astro 5 in server output mode with the Node adapter (standalone), TypeScript,
Node 22 (20.3 and up work), a JSON file store, HTTPS with Node's own `fetch`. The kit's own README is written by
`scripts/create-kit.mjs`; this file is for people working on the stack. In a kit this folder is `web/`.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack astro   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/astro
npm install
npm run dev                                           # http://localhost:4321, host dashboard /host (code "demo")
npm test                                              # Vitest: the kit API and the pages (Astro's container API)
npm run typecheck && npm run build && npm start       # what Docker runs: node dist/server/entry.mjs
```
Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>` (or in `kit.config.json`,
read again when it changes). Demo tokens without the live demo service: `node scripts/verify/mock-demo-token.mjs 3399`
and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399` (stand-in tokens: they show the flow, meethour.io does not accept
them). Without a local Node, run the checks the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c 'npm ci && npm run typecheck && npm test && npm run build'
```
Docker (in a kit): `docker compose up` builds the `Dockerfile` here: `node dist/server/entry.mjs` on `0.0.0.0:4321`
(`HOST` / `PORT`) as the image's non-root `node` user, a `HEALTHCHECK` on `/api/kit/health`, data in the `kit-data`
volume (`/app/data`).

Settings: the kit's `.env` values (`contract/kit-api.md` › Environment) from the environment; without Docker the app
also reads this folder's `.env` and the kit folder's `.env` one level up, the way docker compose reads it
(`src/lib/server/settings.ts`; values already set win). They are read at run time with `process.env`, never baked in
at build time. `KIT_STORE_PATH` moves the JSON file, `PORT` / `HOST` the address.

## Where things are
| Path | What |
|---|---|
| `astro.config.mjs` | `output: 'server'`, `@astrojs/node` standalone, port 4321 |
| `src/pages/api/kit/[...path].ts` | Every `/api/kit/*` route (public and host), one line: `handleKitApi` in `src/lib/server/api.ts` |
| `src/pages/api/webhooks/meethour.ts`, `stripe.ts` | The receivers: `X-Signature` and `Stripe-Signature`, checked on the raw body |
| `src/pages/*.astro`, `src/layouts/Layout.astro`, `src/components/` | The pages: home, `/book`, `/visit/[id]/waiting`, `/visit/[id]`, `/host`, `/host/session/[id]`, `/host/session/[id]/observe`, 404; the page frame; the shop panel |
| `src/lib/server/api.ts` | The kit API over HTTP: Web `Request` in, `Response` out (routes, the host cookie and sign-in limit, every error as `{ error, message }`, `plan_required`) |
| `src/lib/server/service.ts` | The logic: slots, sessions, bookings, waiting room, join (tokens by role), payments and orders, silent observer, host dashboard, webhooks |
| `src/lib/server/meethour.ts` | **The Meet Hour client** (API v1.2): access token (kept until it expires), schedule meeting (`ghost_owner` for observer use cases), getjwt for app users (never contacts) with `ui_config.applyMeetingSettings: "true"`, webinar calls, contacts, recordings, demo token (the answer's `domain`), `X-Signature` |
| `src/lib/server/stripe.ts` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `src/lib/server/conference.ts` | Conference UI / Config Settings layering, the host's Meeting settings, the ghost toolbar, mobile feature flags |
| `src/lib/server/kit.ts`, `settings.ts` | Theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`), My brand, the environment, demo or live mode, payments and products |
| `src/lib/server/pages.ts` | What each page renders with, and the `#kit-data` JSON the page script reads |
| `src/lib/server/store.ts` | The JSON file store (`data/kit-store.json`): sessions, bookings, orders, webhook events, the host's Meeting settings. Swap it for your database |
| `src/lib/server/http.ts` | The HTTP client every outgoing call uses (tests put a fake in its place) |
| `src/lib/server/theme.ts`, `icons.ts`, `text.ts` | Theme tokens (light and dark, the same maths as every stack), Feather icons, texts and amounts |
| `public/css/kit.css`, `public/js/*.js` | The Laravel stack's files as they are (plain JS, no build step, no UI framework); `public/themes/` gets the 22 photos from `scripts/create-kit.mjs`. The meeting is embedded with the Meet Hour External API script (`external_api.min.js`, `scriptUrl` from the join answer) |
| `test/` | Vitest: the kit API called with Web Requests and a fake HTTP client (Meet Hour, the demo token service, Stripe); the pages rendered with Astro's container API; tokens by role, payments, orders, observer, webhooks, live-mode request bodies, and every theme × use case (`matrix.test.ts`) |

`kit/catalog.json`, `kit.config.json` and `public/themes/` are written by `scripts/create-kit.mjs` (git-ignored here).

## Use case features (contract 1.1)
- **Payments.** `payment.mode: "booking"` (paid sessions, marketplace): new bookings are `unpaid` with `amount` and
  `currency` (`KIT_PRICE` / `KIT_CURRENCY` override the use case's price); join answers `402 payment_required` until
  `POST /api/kit/bookings/{id}/pay` marks it paid. `payment.mode: "products"` (live shopping, fundraising):
  `GET /api/kit/products` (`kit.config.json` `products` replaces the list), `POST /api/kit/orders` (quantity 1-10, an
  `orderToken` whose hash is stored), `GET /api/kit/orders/{id}` with `X-Order-Token`. No `STRIPE_SECRET_KEY`: test
  payments, paid at once, and the pages say "Test payment: no money is taken". With it: a Stripe Checkout Session
  (`checkoutUrl`; `customer_email` only when the person gave one); `POST /api/webhooks/stripe` (`STRIPE_WEBHOOK_SECRET`,
  300 s) or, without webhooks, reading the booking or order asks Stripe and marks it paid.
- **Silent observer** (`observer: true`, quality review): `POST /api/kit/host/sessions/{id}/observe` and the host
  dashboard's **Observe silently** (`/host/session/{id}/observe`). Live: the meeting is scheduled with `ghost_owner: 1`
  and the observer's getjwt is app user `observer` with the owner's own e-mail (`MEETHOUR_USERNAME`) as moderator, with
  the ghost toolbar in `ui_config`. Demo: a guest token named "<name> (observer)", `observerVisible: true`, and the page
  says the observer is visible. Other use cases answer `404`.
- **White-label** (`whiteLabel: true`): the catalog preset goes into every token (no watermark, no "Powered by", no
  app-download logo, straight in, the brand's name and logo); the kit's pages drop the "Video meetings by Meet Hour" line.
- **Tokens by role**: host (host code) moderator, guest (booking token) participant, observer a hidden moderator in live
  mode and a visible guest in demo mode; no host or observer token without the host code; host and guests share the
  session's meeting. Demo bookings say nothing is scheduled ahead (`copy.demo.booked`); in live mode booking schedules
  the meeting at once and the host dashboard marks it (`copy.demo.scheduled`).
- **Plans**: in live mode Meet Hour's code 1181 becomes `402 { error: "plan_required", plan, message }`; the host
  dashboard shows the Webinar plan badge for webinar-plan use cases.

## Notes
- **Astro conventions, small on purpose**: file-based routes, `.astro` pages rendered on request, API endpoints that
  hand a Web `Request` to plain TypeScript functions, no UI framework (the page scripts are vanilla JS islands in
  `public/js/`). Server code lives in `src/lib/server/` and only runs on the server.
- **Origin check off**: the only POST routes are the kit API and the webhook receivers, called by mobile apps, Meet
  Hour and Stripe without an `Origin` header, so `security.checkOrigin` is `false`. The routes guard themselves:
  booking and order tokens (hashes stored), the host code (`X-Host-Code`, or the `kit_host` cookie, which is
  `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, and a hash of the code), and the webhook signatures.
- **Host sign-in** is limited to 30 tries a minute per address.
- **Store**: Node runs one request's synchronous code at a time, so each load-change-save in `update()` is never
  interleaved; run one server process per store file.
- **The webhook test** posts to the server's own port (`127.0.0.1:$PORT`); if that cannot be reached it checks the same
  signed body in-process.
- **Meet Hour REST API**: the kit calls it directly with `fetch`, so every body is exactly the contract's (app user
  fields for getjwt, no `contact_id`, the webinar and demo token calls); the SDK catalogue is at
  https://github.com/v-empower/MeetHour-Web-MobileSDKs.
