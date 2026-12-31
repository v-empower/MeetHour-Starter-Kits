# Symfony web stack (developer notes)

The Symfony web part of a Meet Hour starter kit: server-rendered pages, the kit API (`contract/kit-api.md`, contract
**1.1**) and the Meet Hour and Stripe calls. Symfony 7.4 (LTS) on PHP 8.2+: controllers with `#[Route]` attributes on
the contract's paths, Twig templates, Symfony HttpClient for Meet Hour and Stripe, SQLite through Doctrine DBAL (no
ORM), and Symfony Clock for "now". It needs the `pdo_sqlite`, `ctype`, `iconv` and `mbstring` extensions (all in the
official PHP Docker images). The kit's own README comes from `scripts/create-kit.mjs`; this file is for people working
on the stack.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack symfony   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/symfony
composer install
php -S localhost:8000 -t public                          # tables and demo data are made on the first request
vendor/bin/phpunit
```
Without a working local PHP, run the tests the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app php:8.3-cli-alpine sh -c 'apk add --no-cache git unzip >/dev/null; curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer >/dev/null; composer install -q; vendor/bin/phpunit'
```
Settings come from the environment, then `web/.env`, then the kit folder's `.env` (next to `docker-compose.yml`), read
the way docker compose reads it (`src/Kit/KitEnv.php`; Symfony's own `.env` loading is turned off in `composer.json` ›
`extra.runtime`). Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo
tokens without the portal: `node scripts/verify/mock-demo-token.mjs 3399` and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`. Without `APP_ENV` the app runs in Symfony's `dev` environment (the
container is rebuilt when a file changes); Docker sets `APP_ENV=prod`.

## Where things are
| Path | What |
|---|---|
| `src/Controller/KitApiController.php`, `HostApiController.php`, `WebhookController.php` | Every kit API route as a `#[Route]` on the contract's path, and the two webhook receivers; JSON only, `Cache-Control: no-store` |
| `src/EventSubscriber/HostAuthSubscriber.php` | Host endpoints: the `kit_host` cookie or `X-Host-Code`, else `401 host_auth` (before routing) |
| `src/EventSubscriber/KitExceptionSubscriber.php` | Errors as `{ error, message }` under `/api` (unknown routes `404 not_found`), the themed "not found" page elsewhere |
| `src/Controller/PageController.php`, `src/Twig/PageRenderer.php`, `templates/*.twig` | The pages (one layout, `templates/base.html.twig`) and their data for `public/js` |
| `src/Kit/KitService.php` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `src/Kit/MeetHour.php` | Meet Hour API v1.2 with HttpClient: access token, schedule meeting (`ghost_owner` for observer use cases), getjwt for app users, webinar calls, contacts, recordings, demo token, `X-Signature` |
| `src/Kit/Stripe.php` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `src/Kit/Conference.php` | Conference UI / Config Settings layering, the ghost toolbar |
| `src/Kit/Kit.php`, `KitEnv.php` | Theme, use case, settings (`.env`), payment, products |
| `src/Kit/Store.php` | SQLite through Doctrine DBAL (`data/kit.sqlite`, or `KIT_DB_PATH`): sessions, bookings, orders, webhook_events, settings |
| `src/Kit/MeetHourError.php` | Meet Hour errors: `502 meethour`, `503 demo_unavailable`, `402 plan_required` (Meet Hour code 1181) |
| `src/Twig/KitExtension.php` | `icon()`, `fill()`, `kit_asset()`, `|money`, `|kit_json` for the templates |
| `public/js/*.js`, `public/css/kit.css` | The same files as the Laravel stack (plain JS, no build step), light and dark from the theme tokens |
| `tests/` | PHPUnit with Symfony's `WebTestCase`; HTTP to Meet Hour and Stripe is answered by `tests/FakeHttp.php` (`framework.http_client.mock_response_factory`), never sent |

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
Docker installs the Composer packages without the dev ones, warms Symfony's `prod` cache at build time and runs PHP's
built-in server (`php -S 0.0.0.0:8000 -t public`) with 4 workers (`PHP_CLI_SERVER_WORKERS=4`), as a non-root user,
with the data in the `kit-data` volume. For a production site you can serve the same `public/` folder with nginx +
PHP-FPM (`try_files $uri /index.php$is_args$args;`), FrankenPHP or Apache; `var/` and `data/` must be writable by PHP.
