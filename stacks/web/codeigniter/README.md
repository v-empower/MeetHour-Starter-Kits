# CodeIgniter web stack (developer notes)

The CodeIgniter 4 web part of a Meet Hour starter kit: server-rendered pages, the kit API (`contract/kit-api.md`,
contract **1.1**) and the Meet Hour and Stripe calls. CodeIgniter 4.7 on PHP 8.2+, SQLite through CodeIgniter's
database layer, CURLRequest for HTTP, views with a layout. It needs the `intl`, `sqlite3`, `curl` and `mbstring`
extensions; the official PHP Docker images lack `intl`, so the Dockerfile builds it. The kit's own README comes from
`scripts/create-kit.mjs`; this file is for people working on the stack.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack codeigniter   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/codeigniter
composer install
php spark migrate                                           # the tables (writable/data/kit.sqlite); demo data comes on the first request
php spark serve --port 8080
vendor/bin/phpunit
```
Without a local PHP that has intl, run the tests the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app php:8.3-cli-alpine sh -c 'apk add --no-cache git unzip icu-dev >/dev/null; docker-php-ext-install intl >/dev/null; curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer >/dev/null; composer install -q; vendor/bin/phpunit'
```
Settings come from the environment, then `web/.env` (CodeIgniter loads it; quote values with spaces there), then the
kit folder's `.env` (next to `docker-compose.yml`, read the way docker compose reads it). Change the use case or theme
while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo tokens without the portal:
`node scripts/verify/mock-demo-token.mjs 3399` and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

## Where things are
| Path | What |
|---|---|
| `app/Config/Routes.php` | Every page and kit API route; GET routes answer HEAD too |
| `app/Controllers/KitApi.php`, `Webhooks.php` | The kit API and the two webhook receivers; JSON only, `Cache-Control: no-store` |
| `app/Filters/HostAuth.php` | Host endpoints: the `kit_host` cookie or `X-Host-Code`, else `401 host_auth` |
| `app/Controllers/Pages.php`, `app/Views/*.php` | The pages (one layout, `app/Views/layout.php`) and their data for `public/js` |
| `app/Controllers/Errors.php` | Unknown addresses (`Config\Routing::$override404`): JSON under `/api`, the themed page elsewhere |
| `app/Libraries/KitService.php` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `app/Libraries/MeetHour.php` | Meet Hour API v1.2: access token, schedule meeting (`ghost_owner` for observer use cases), getjwt for app users, webinar calls, contacts, recordings, demo token, `X-Signature` |
| `app/Libraries/Stripe.php` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `app/Libraries/Conference.php` | Conference UI / Config Settings layering, the ghost toolbar |
| `app/Libraries/Kit.php`, `KitEnv.php` | Theme, use case, settings (`.env`), payment, products |
| `app/Libraries/Http/CurlHttp.php` | Outgoing HTTP with CodeIgniter's CURLRequest (the `kitHttp` service in `app/Config/Services.php`) |
| `app/Models/KitStore.php`, `app/Database/Migrations` | SQLite (`writable/data/kit.sqlite`, or `KIT_DB_PATH`): sessions, bookings, orders, webhook_events, settings |
| `app/Exceptions/MeetHourError.php` | Meet Hour errors: `502 meethour`, `503 demo_unavailable`, `402 plan_required` (Meet Hour code 1181) |
| `public/js/*.js`, `public/css/kit.css` | The same files as the Laravel stack (plain JS, no build step), light and dark from the theme tokens |
| `tests/feature`, `tests/_support` | PHPUnit with CodeIgniter's test tools (`FeatureTestTrait`, `DatabaseTestTrait`); HTTP to Meet Hour and Stripe is faked (`tests/_support/FakeHttp.php`), never sent |

## Use case features (contract 1.1)
- **Payments.** `payment.mode: "booking"` (paid sessions, marketplace): new bookings are `unpaid` with `amount` and
  `currency` (`KIT_PRICE` / `KIT_CURRENCY` override the use case's price); join answers `402 payment_required` until
  `POST /api/kit/bookings/{id}/pay` marks it paid. `payment.mode: "products"` (live shopping, fundraising):
  `GET /api/kit/products` (kit.config.json `products` replaces the list), `POST /api/kit/orders` (quantity 1-10, an
  `orderToken` whose hash is stored), `GET /api/kit/orders/{id}` with `X-Order-Token`. No `STRIPE_SECRET_KEY`: test
  payments, paid at once, and the pages say "Test payment: no money is taken". With it: a Stripe Checkout Session
  (`checkoutUrl`); `POST /api/webhooks/stripe` (`STRIPE_WEBHOOK_SECRET`) or, without webhooks, reading the booking or
  order asks Stripe and marks it paid.
- **Silent observer** (`observer: true`, quality review): `POST /api/kit/host/sessions/{id}/observe` and the host
  dashboard's **Observe silently** (`/host/session/{id}/observe`). Live: the meeting is scheduled with `ghost_owner: 1`
  and the observer's getjwt is app user `observer` with the owner's own e-mail (`MEETHOUR_USERNAME`) as moderator,
  with the ghost toolbar in `ui_config`. Demo: a guest token named "<name> (observer)", `observerVisible: true`, and
  the page says the observer is visible. Other use cases answer `404`.
- **White-label** (`whiteLabel: true`): the catalog preset goes into every token (no watermark, no "Powered by", no
  app-download logo, straight in, the brand's name and logo); the kit's pages drop the "Video meetings by Meet Hour" line.
- **Tokens by role**: host (host code) moderator, guest (booking token) participant, observer hidden moderator in live
  mode and a visible guest in demo mode; no host or observer token without the host code; host and guests share the
  session's meeting. Demo bookings say nothing is scheduled ahead (`copy.demo.booked`); in live mode the host dashboard
  marks sessions with a Meet Hour meeting (`copy.demo.scheduled`).
- **Plans**: in live mode Meet Hour's code 1181 becomes `402 { error: "plan_required", plan, message }`; the host
  dashboard shows the Webinar plan badge for webinar-plan use cases.

## Serving it
Docker builds `intl`, installs the Composer packages without the dev ones, runs `php spark migrate` and then PHP's
built-in server with CodeIgniter's router script (`php spark serve` does the same) with 4 workers
(`PHP_CLI_SERVER_WORKERS=4`), as a non-root user, with the data in the `kit-data` volume and `CI_ENVIRONMENT=production`.
For a production site you can serve the same `public/` folder with nginx + PHP-FPM (`try_files $uri /index.php?$query_string;`)
or Apache (`public/.htaccess`); `writable/` must be writable by PHP.
