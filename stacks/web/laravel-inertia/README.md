# Laravel + Inertia (Vue) web stack (developer notes)

The Laravel + Inertia web part of a Meet Hour starter kit: Vue 3 pages rendered by Inertia, the kit API
(`contract/kit-api.md`, contract **1.1**) and the Meet Hour and Stripe calls. Laravel 12, PHP 8.3, Inertia 3, Vue 3,
Vite, SQLite. The backend (kit API, Meet Hour client, Stripe, store, webhooks) is the Laravel kit's; only the pages
differ. The kit's own README is written by `scripts/create-kit.mjs`; this file is for people working on the stack.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack laravel-inertia   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/laravel-inertia
composer install
npm install
npm run build                                          # the Vue pages into public/build (or npm run dev while you work on them)
php artisan kit:setup                                  # .env, app key, SQLite file, tables, demo data
php artisan serve
php artisan test                                       # PHPUnit: kit API, Meet Hour and Stripe calls, page props
npm test                                               # Vitest: the Vue pages, every theme × use case
```
`npm run dev` (Vite with hot reload) next to `php artisan serve` while you change the pages. The Docker image builds
the pages with Node, then runs PHP only (`Dockerfile`, two stages).

Without a working local PHP, run the PHP tests the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app php:8.3-cli-alpine sh -c 'apk add --no-cache git unzip sqlite nodejs npm >/dev/null; curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer >/dev/null; composer install -q; npm ci; npm test; php artisan test'
```
Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo tokens without the
portal: `node scripts/verify/mock-demo-token.mjs 3399` and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

## Where things are
| Path | What |
|---|---|
| `routes/web.php`, `app/Http/Controllers/PageController.php` | The pages: `Inertia::render('Home' ...)` with the theme, texts and use case features as props |
| `app/Providers/AppServiceProvider.php` | Props every page shares (`kit`: brand, links, mode, words, time zone) and the root view's title and theme colours |
| `resources/views/app.blade.php` | The root view: theme CSS variables (light and dark), `public/css/kit.css`, `@vite`, `@inertia` |
| `resources/js/pages/*.vue` | Home, Book, Waiting (payment step), Visit (meeting, shop), Host (dashboard), HostMeeting (host and silent observer), NotFound |
| `resources/js/components/` | `MeetHourMeeting.vue` (the External API embed: toolbar as `configOverwrite.toolbarButtons`), `PayStep.vue`, `ShopPanel.vue`, `host/*` (dashboard tabs) |
| `resources/js/lib/kit.js`, `resources/js/lib/meeting.js` | Kit API calls, texts, amounts, times, what the device keeps; the embed's options |
| `routes/api.php`, `app/Http/Controllers/KitApiController.php` | Every kit API route; JSON only, `Cache-Control: no-store` |
| `app/Support/KitService.php` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `app/Support/MeetHour.php` | Meet Hour API v1.2: access token, schedule meeting (`ghost_owner` for observer use cases), getjwt for app users (`ui_config.applyMeetingSettings: "true"`), webinar calls, contacts, recordings, demo token (its `domain`), `X-Signature` |
| `app/Support/Stripe.php` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `app/Support/Conference.php` | Conference UI / Config Settings layering, the ghost toolbar |
| `app/Support/Kit.php` | Theme, use case, `.env` settings, payment, products |
| `database/migrations` | sessions, bookings (+ payment columns), webhook_events, settings, orders |
| `tests/Feature` | PHPUnit: HTTP to Meet Hour and Stripe is faked (`Http::fake`); pages checked with Inertia's `assertInertia` |
| `tests/js` | Vitest + Vue Test Utils (happy-dom): the pages with a fake kit API, and the home page for all 414 theme × use case pairs |

## How the pages work
Laravel picks the page and its props; Inertia renders the Vue page in the browser (no server-side rendering, so no Node
process next to PHP). The pages call the kit API with `fetch` for live data (slots, the waiting room every 4 s, the
host overview every 5 s, joining, payments, orders), exactly as the mobile app does, so the kit API stays the one
contract. Links between pages are Inertia visits. The roles are never decided in the browser: the guest sends the
booking token, the host and the observer the host code (cookie), and the server answers with that person's token.

## Use case features (contract 1.1)
- **Payments.** `payment.mode: "booking"` (paid sessions, marketplace): new bookings are `unpaid` with `amount` and
  `currency` (`KIT_PRICE` / `KIT_CURRENCY` override the use case's price); join answers `402 payment_required` until
  `POST /api/kit/bookings/{id}/pay` marks it paid. `payment.mode: "products"` (live shopping, fundraising):
  `GET /api/kit/products` (kit.config.json `products` replaces the list), `POST /api/kit/orders` (quantity 1-10, an
  `orderToken` whose hash is stored), `GET /api/kit/orders/{id}` with `X-Order-Token`. No `STRIPE_SECRET_KEY`: test
  payments, paid at once, and the pages say "Test payment: no money is taken". With it: a Stripe Checkout Session
  (`checkoutUrl`); `POST /api/webhooks/stripe` (`STRIPE_WEBHOOK_SECRET`) or, without webhooks, reading the booking or
  order asks Stripe and marks it paid. Pages: `PayStep.vue` in the waiting room and on the meeting page,
  `ShopPanel.vue` on the home and meeting pages, paid / unpaid badges and the Orders tab on the host dashboard.
- **Silent observer** (`observer: true`, quality review): `POST /api/kit/host/sessions/{id}/observe` and the host
  dashboard's **Observe silently** (`/host/session/{id}/observe`). Live: the meeting is scheduled with `ghost_owner: 1`
  and the observer's getjwt is app user `observer` with the owner's own e-mail (`MEETHOUR_USERNAME`) as moderator,
  with the ghost toolbar in `ui_config`. Demo: a guest token named "<name> (observer)", `observerVisible: true`, and
  the page says the observer is visible. Other use cases answer `404`.
- **White-label** (`whiteLabel: true`): the catalog preset goes into every token (no watermark, no "Powered by", no
  app-download logo, straight in, the brand's name and logo); the pages drop the "Video meetings by Meet Hour" line.
- **Tokens by role**: host (host code) moderator, guest (booking token) participant, observer hidden moderator in live
  mode and a visible guest in demo mode; no host or observer token without the host code; host and guests share the
  session's meeting. Demo bookings say nothing is scheduled ahead (`copy.demo.booked`); in live mode the host dashboard
  marks sessions with a Meet Hour meeting (`copy.demo.scheduled`).
- **Plans**: in live mode Meet Hour's code 1181 becomes `402 { error: "plan_required", plan, message }`; the host
  dashboard shows the Webinar plan badge for webinar-plan use cases.

## Known limits
- The pages render in the browser (Inertia without server-side rendering), so they need JavaScript; the kit API works
  without it. Inertia's SSR is not set up: it needs an SSR entry (`resources/js/ssr.js`), `vite build --ssr`, a Node
  process next to PHP (`php artisan inertia:start-ssr`) and `INERTIA_SSR_ENABLED=true`.
