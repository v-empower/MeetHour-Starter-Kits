# NestJS web stack (developer notes)

The NestJS web part of a Meet Hour starter kit: server-rendered pages (EJS views ported from the Laravel stack's Blade
views), the kit API ([`contract/kit-api.md`](../../../contract/kit-api.md), contract **1.1**) and the Meet Hour and
Stripe calls. NestJS 11 on Express, TypeScript, Node 22 (20 and up work), a JSON file store, HTTPS with Node's own
`fetch`. The kit's own README is written by `scripts/create-kit.mjs`; this file is for people working on the stack. In
a kit this folder is `web/`.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack nestjs   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/nestjs
npm install
npm run start:dev                                       # http://localhost:3000, host dashboard /host (code "demo")
npm test                                                # Jest + supertest on the whole Nest app
npm run typecheck && npm run build && npm start         # what Docker runs: node dist/main.js
```
Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>` (or in `kit.config.json`,
read again when it changes). Demo tokens without the live demo service: `node scripts/verify/mock-demo-token.mjs 3399`
and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399` (stand-in tokens: they show the flow, meethour.io does not accept
them). Without a local Node, run the tests the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c 'npm ci && npm run typecheck && npm test && npm run build'
```
Docker (in a kit): `docker compose up` builds the `Dockerfile` here: `node dist/main.js` on `0.0.0.0:3000` as the
image's non-root `node` user, a `HEALTHCHECK` on `/api/kit/health`, data in the `kit-data` volume (`/app/data`).

Settings: the kit's `.env` values (`contract/kit-api.md` › Environment) from the environment; without Docker the app
also reads this folder's `.env` and the kit folder's `.env` one level up, the way docker compose reads it
(`src/kit/settings.ts`; values already set win). `KIT_STORE_PATH` moves the JSON file, `PORT` the port.

## Where things are
| Path | What |
|---|---|
| `src/main.ts`, `src/setup.ts` | Start-up: `NestFactory.create(AppModule, { rawBody: true })`, `public/` at the site root, the EJS views, `Cache-Control: no-store` on `/api`; listens on `0.0.0.0:$PORT` |
| `src/app.module.ts` | `KitModule` (services), `ApiModule` (kit API controllers), `PagesModule` (pages), the errors filter |
| `src/api/kit.controller.ts` | The public kit API (`/api/kit/*`): health, config, slots, sessions, bookings (check-in, join, pay), products, orders |
| `src/api/host.controller.ts`, `host.guard.ts` | The host API (`/api/kit/host/*`): sign-in (httpOnly cookie, or `X-Host-Code`), overview, sessions, admit, join, observe, contacts, recordings, webhook test, Meeting settings |
| `src/api/webhooks.controller.ts` | The receivers: `/api/webhooks/meethour` (`X-Signature`) and `/api/webhooks/stripe` (`Stripe-Signature`), on the raw body |
| `src/errors.filter.ts` | Every error as `{ error, message }` under `/api` (kit errors, Meet Hour and Stripe failures, `plan_required`, unknown routes, bodies that are not JSON); the themed 404 page elsewhere |
| `src/kit/kit.service.ts` | The logic: slots, sessions, bookings, waiting room, join (tokens by role), payments and orders, silent observer, host dashboard, webhooks |
| `src/kit/meethour.service.ts` | **The Meet Hour client** (API v1.2): access token (kept until it expires), schedule meeting (`ghost_owner` for observer use cases), getjwt for app users (never contacts) with `ui_config.applyMeetingSettings: "true"`, webinar calls, contacts, recordings, demo token, `X-Signature` |
| `src/kit/stripe.service.ts` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `src/kit/conference.service.ts` | Conference UI / Config Settings layering, the host's Meeting settings, the ghost toolbar, mobile feature flags |
| `src/kit/kit-config.service.ts` | Theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`), My brand, the environment, demo or live mode, payments and products |
| `src/kit/store.service.ts` | The JSON file store (`data/kit-store.json`): sessions, bookings, orders, webhook events, the host's Meeting settings. Swap this class for your database |
| `src/kit/http.ts` | The `FETCH` provider every outgoing call uses (tests override it) |
| `src/kit/theme.ts`, `icons.ts`, `text.ts` | Theme tokens (light and dark, the same maths as every stack), Feather icons, texts and amounts |
| `src/pages/`, `views/` | The pages: `PagesService` gives each EJS view its texts and the `#kit-data` JSON the page script reads; `views/partials/head.ejs` and `foot.ejs` are the page frame |
| `public/css/kit.css`, `public/js/*.js` | The Laravel stack's files as they are (plain JS, no build step); `public/themes/` gets the 22 photos from `scripts/create-kit.mjs` |
| `test/` | Jest with `@nestjs/testing` and supertest: the whole app on a free port with `FETCH` faked (Meet Hour, the demo token service, Stripe); tokens by role, payments, orders, observer, webhooks, live-mode request bodies, and every theme × use case (`matrix.spec.ts`) |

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
  the meeting at once and the host dashboard marks it (`copy.demo.scheduled`). The demo meeting runs on the `domain`
  the demo service answers.
- **Plans**: in live mode Meet Hour's code 1181 becomes `402 { error: "plan_required", plan, message }`; the host
  dashboard shows the Webinar plan badge for webinar-plan use cases.

## Notes
- **Nest conventions, small on purpose**: one global `KitModule` of injectable services, thin controllers that map the
  contract's paths one to one (`@HttpCode(200)` where the contract answers 200 to a POST), a guard for the host, one
  exception filter. Request bodies are read as plain objects and checked by the service against the contract's rules
  (no class-validator: the contract is forgiving and answers its own error codes).
- **Store**: Node runs one request's synchronous code at a time, so each load-change-save in `StoreService.update()` is
  never interleaved; run one process per store file.
- **The webhook test** posts to the server's own listening address (`127.0.0.1:<the port the request came in on>`);
  if that cannot be reached it checks the same signed body in-process.
- **Host sign-in** is limited to 30 tries a minute per address. The cookie is `HttpOnly`, `SameSite=Lax` (and `Secure`
  on HTTPS or with an `https://` `KIT_PUBLIC_URL`); its value is a hash of the host code, never the code.
- **Meet Hour REST API**: the kit calls it directly with `fetch`, so every body is exactly the contract's (app user
  fields for getjwt, no `contact_id`, the webinar and demo token calls); the SDK catalogue is at
  https://github.com/v-empower/MeetHour-Web-MobileSDKs.
