# Remix web stack (developer notes)

The Remix web part of a Meet Hour starter kit: server-rendered React pages, the kit API
([`contract/kit-api.md`](../../../contract/kit-api.md), contract **1.1**) and the Meet Hour and Stripe calls, in one
app. Remix v2 continues as **React Router 7**: this is React Router 7 in framework mode (`@react-router/dev` with Vite,
server rendering, route modules with loaders and actions, resource routes), the way new Remix apps are built. React 19,
TypeScript, Node 22 (20.19 and up work), a JSON file store, HTTPS with Node's own `fetch`, and the meeting embedded with
`meet-hour-react-web-sdk`. The kit's own README is written by `scripts/create-kit.mjs`; this file is for people working
on the stack. In a kit this folder is `web/`.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack remix   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/remix
npm install
npm run dev                                            # http://localhost:3000, host dashboard /host (code "demo")
npm test                                               # Vitest: kit API, pages, components, every theme × use case
npm run typecheck && npm run build && npm start        # what Docker runs: react-router-serve ./build/server/index.js
```
Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>` (or in `kit.config.json`).
Demo tokens without the live demo service: `node scripts/verify/mock-demo-token.mjs 3399` and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399` (stand-in tokens: they show the flow, meethour.io does not accept them).
Without a local Node, run the tests the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c 'npm ci && npm run typecheck && npm test && npm run build'
```
Docker (in a kit): `docker compose up` builds the `Dockerfile` here: `react-router-serve` on `0.0.0.0:3000` as the
image's non-root `node` user, a `HEALTHCHECK` on `/api/kit/health`, data in the `kit-data` volume (`/app/data`).

Settings: the kit's `.env` values (`contract/kit-api.md` › Environment) from the environment; without Docker the app
also reads this folder's `.env` and the kit folder's `.env` one level up, the way docker compose reads it
(`app/.server/kit.ts`; values already set win). `KIT_STORE_PATH` moves the JSON file, `PORT` the port.

## Where things are
| Path | What |
|---|---|
| `app/routes.ts` | Every route: the pages and, at the contract's exact paths, the kit API (`api/kit/*`) and the two webhook receivers |
| `app/root.tsx` | The document: theme colours (light and dark) from the root loader, `kit.css`, the header and footer (`components/Shell.tsx`), the themed error and 404 page |
| `app/routes/home.tsx`, `book.tsx` | Home (theme photo and texts, the shop for use cases that sell) and booking (free times by day with `?date=`, the timetable, or the queue); the booking `action` books and redirects to the waiting room |
| `app/routes/waiting.tsx`, `visit.tsx` | The waiting room (check-in, admitted, the payment step, the demo note) and the guest's meeting (payment step on `402`, the shop under the meeting) |
| `app/routes/host.tsx` | The host dashboard: its `loader` reads the overview (every 5 seconds while open), its `action` signs in and out (httpOnly cookie), admits, adds sessions and sends the test webhook; tabs for Meeting settings, orders, webhooks, contacts and recordings (`?tab=`) |
| `app/routes/host-session.tsx` | The host's side of a session (`/host/session/:id`, moderator) and Observe silently (`/host/session/:id/observe`, quality review) |
| `app/routes/api.kit.ts`, `api.webhooks.*.ts` | Resource routes (no page): `/api/kit/*` (GET and POST), `/api/webhooks/meethour` (`X-Signature`) and `/api/webhooks/stripe` (`Stripe-Signature`) |
| `app/.server/api.ts` | The kit API router: every route of the contract, the same JSON and error codes (`plan_required`, `demo_unavailable` ...) |
| `app/.server/service.ts` | The logic: slots, sessions, bookings, waiting room, join (tokens by role), payments and orders, silent observer, host dashboard, webhooks |
| `app/.server/meethour.ts` | **The Meet Hour client** (API v1.2): access token (kept until it expires), schedule meeting (`ghost_owner` for observer use cases), getjwt for app users (never contacts) with `ui_config.applyMeetingSettings: "true"`, webinar calls, contacts, recordings, demo token (with the meeting `domain` it answers), `X-Signature` |
| `app/.server/stripe.ts` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `app/.server/conference.ts` | Conference UI / Config Settings layering, the host's Meeting settings, mobile feature flags |
| `app/.server/kit.ts` | Settings, theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`), My brand, demo or live mode, payments and products |
| `app/.server/store.ts` | The JSON file store (`data/kit-store.json`): sessions, bookings, orders, webhook events, the host's Meeting settings. Swap it for your database |
| `app/.server/pages.ts`, `host.ts`, `icons.ts`, `theme.ts` | What each page's loader hands its component, the host cookie, Feather icons rendered on the server, theme tokens (the same maths as every stack) |
| `app/components/` | `Meeting` (meet-hour-react-web-sdk), `PayStep`, `Shop`, `MeetingSettings`, `Shell`, `ThemeToggle`, `JoinProblem` |
| `app/kit.css` | The Laravel stack's `public/css/kit.css` as it is; the components render the same markup as its pages |
| `test/` | Vitest: the kit API through its resource routes with plain `Request`s (`api.test.ts`), the logic with Meet Hour, the demo token service and Stripe faked (`service.test.ts`, `features.test.ts`), pages rendered by the route modules on the server (`pages.test.tsx`), the payment step and shop with Testing Library (`components.test.tsx`), theme tokens (`theme.test.ts`) and every theme × use case (`matrix.test.tsx`) |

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
- **React Router conventions, small on purpose**: config routes in `app/routes.ts`; page data comes from loaders
  (`useLoaderData`), forms post to actions (`<Form>`, `useFetcher`) and the host dashboard refreshes with
  `useRevalidator`; server code lives in `app/.server/`, which React Router never sends to the browser. The waiting
  room, the meeting page and the shop call the same `/api/kit` routes as the mobile app, from the browser, because the
  guest's booking token and orders are kept on the device (`localStorage`).
- **The meeting**: `components/Meeting.tsx` loads `meet-hour-react-web-sdk` in the browser only (a lazy import), with
  the join answer's `domain`, `jwt`, `passcode` and `apiKey`, `release` from `scriptUrl`, and `configOverwrite.toolbarButtons`
  = `join.conference.toolbar` (plus `interfaceConfigOverwrite.TOOLBAR_BUTTONS`, harmless).
- **Store**: Node runs one request's synchronous code at a time, so each load-change-save in `store.update()` is never
  interleaved; run one process per store file.
- **The webhook test** posts to the server's own port on `127.0.0.1` (which works inside Docker, where the browser's
  address does not); if that cannot be reached it checks the same signed body in-process.
- **Host sign-in**: the cookie is `HttpOnly`, `SameSite=Lax` (and `Secure` on HTTPS or with an `https://`
  `KIT_PUBLIC_URL`); its value is a hash of the host code, never the code. The mobile app sends `X-Host-Code`.
- **Meet Hour REST API**: the kit calls it directly with `fetch`, so every body is exactly the contract's (app user
  fields for getjwt, no `contact_id`, the webinar and demo token calls); the SDK catalogue is at
  https://github.com/v-empower/MeetHour-Web-MobileSDKs.
- **React Router 8** is out; this stack is on React Router 7 (npm dist-tag `version-7`), the direct continuation of
  Remix v2. The build prints React Router's future-flag notes for v8; they are informational.
