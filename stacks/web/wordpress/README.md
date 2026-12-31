# WordPress web stack (developer notes)

The WordPress web part of a Meet Hour starter kit: a WordPress plugin, `meethour-starter-kit`, with the kit's pages,
the kit API (`contract/kit-api.md`, contract **1.1**) and the Meet Hour and Stripe calls, plus a ready WordPress in
Docker. The plugin is plain PHP 8.2+ in WordPress style (no framework, no Composer at run time): rewrite rules send
the kit's paths to the plugin, which answers them with its own small router, templates and a SQLite store. It needs
the `pdo_sqlite` and `mbstring` extensions (both in the official WordPress images). The kit's own README comes from
`scripts/create-kit.mjs`; this file is for people working on the stack.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack wordpress   # from the repository root: catalog, photos, kit.config.json
node scripts/create-kit.mjs --theme clinic --use-case telehealth --web wordpress --mobile react-native --out out/wp
cd out/wp && cp .env.example .env && docker compose up --build   # http://localhost:8080, host dashboard at /host
```
The first start installs WordPress with WP-CLI (admin user from `WP_ADMIN_USER` / `WP_ADMIN_PASSWORD`; an empty
password gets a random one, printed once in `docker compose logs web`) and activates the plugin. There is no setup
screen. `docker compose down -v` starts again from nothing.

Tests (PHPUnit, with the few WordPress functions the plugin calls stubbed in `tests/wp-stubs.php`, so no WordPress
install or database is needed) and the WordPress Coding Standards check:
```bash
cd stacks/web/wordpress
composer install && vendor/bin/phpcs && vendor/bin/phpunit
```
Without a local PHP, run them the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app php:8.3-cli-alpine sh -c 'apk add --no-cache git unzip >/dev/null; curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer >/dev/null; composer install -q; vendor/bin/phpcs && vendor/bin/phpunit'
```
Demo tokens without the portal: `node scripts/verify/mock-demo-token.mjs 3399` and
`MEETHOUR_DEMO_TOKEN_URL=http://host.docker.internal:3399` in the kit's `.env`.

## Settings
Every setting of `contract/kit-api.md` › Environment (`MEETHOUR_CLIENT_ID`, `HOST_ACCESS_CODE`, `KIT_THEME`,
`STRIPE_SECRET_KEY`, ...) is read from a constant in `wp-config.php` first, then from the environment:
```php
define( 'MEETHOUR_CLIENT_ID', '...' );
define( 'KIT_THEME', 'clinic' );
```
In Docker the kit folder's `.env` is the environment (`env_file` in `docker-compose.yml`). `kit.config.json` (theme,
use case, brand, Meeting settings from the Meet Hour Studio, products) is read from the plugin folder, else from the
folder above it (`web/kit.config.json` while developing); the Docker image copies `web/kit.config.json` into the
plugin. The kit's data is a SQLite file of its own, separate from the WordPress database: `KIT_DB_PATH` (Docker:
`/var/lib/meethour-kit/kit.sqlite` in the `kit-data` volume), else `wp-content/meethour-starter-kit/kit.sqlite`
(closed to visitors on Apache with an `.htaccess`; on nginx set `KIT_DB_PATH` outside the web root).

## How WordPress serves the kit
`includes/Plugin.php` adds rewrite rules (`add_rewrite_rule`, written on activation and whenever the plugin's rules
change) for the front page, `/book`, `/visit/...`, `/host...`, `/themes/<key>.jpg`, `/api/kit/*`,
`/api/webhooks/meethour` and `/api/webhooks/stripe`, all to `index.php?meethour_kit=...`. On `parse_request` the plugin
answers those requests itself (`App::handle()`) and stops, before WordPress queries posts or loads the theme, so the
paths are exactly the contract's (no `/wp-json`) and the answers are the same JSON as every other kit. WordPress keeps
everything else: posts and pages, `wp-admin`, `/wp-json`, and `?p=` / `?preview=` / `?rest_route=` links on the front
page. Kit pages are documents of their own (`templates/layout.php` with `assets/css/kit.css`); add things to their
`<head>` or the end of `<body>` with the `meethour_starter_kit_head` and `meethour_starter_kit_footer` actions.

## Where things are
| Path | What |
|---|---|
| `meethour-starter-kit/meethour-starter-kit.php` | Plugin header; loads `includes/autoload.php` and starts `Plugin` |
| `meethour-starter-kit/includes/Plugin.php` | WordPress glue: rewrite rules, `parse_request`, activation, the Plugins screen link |
| `meethour-starter-kit/includes/App.php`, `Router.php` | Routes (pages and kit API), errors as `{ error, message }` |
| `meethour-starter-kit/includes/Api.php` | Every kit API route; JSON only, `Cache-Control: no-store` |
| `meethour-starter-kit/includes/Pages.php`, `templates/*.php` | The pages and their data for `assets/js` |
| `meethour-starter-kit/includes/KitService.php` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `meethour-starter-kit/includes/MeetHour.php` | Meet Hour API v1.2: access token, schedule meeting (`ghost_owner` for observer use cases), getjwt for app users, webinar calls, contacts, recordings, demo token, `X-Signature` |
| `meethour-starter-kit/includes/Stripe.php` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `meethour-starter-kit/includes/Http/WpHttp.php` | Outgoing HTTP with the WordPress HTTP API (`wp_remote_request`) |
| `meethour-starter-kit/includes/Conference.php` | Conference UI / Config Settings layering, the ghost toolbar |
| `meethour-starter-kit/includes/Kit.php`, `Settings.php` | Theme, use case, settings (`wp-config.php`, environment), payment, products |
| `meethour-starter-kit/includes/Store.php` | SQLite: sessions, bookings, orders, webhook_events, settings |
| `meethour-starter-kit/assets/` | `kit.css` and the page scripts: the same files as the Laravel stack (plain JS, no build step) |
| `Dockerfile`, `docker/`, `docker-compose.kit.yml` | The ready WordPress: Apache on 8080 as `www-data`, WP-CLI install on first start (`docker/kit-entrypoint.sh`), MariaDB |
| `tests/` | PHPUnit: requests go straight to `App::handle()`; HTTP to Meet Hour and Stripe is faked (`tests/FakeHttp.php`), never sent |

## Use case features (contract 1.1)
- **Payments.** `payment.mode: "booking"` (paid sessions, marketplace): new bookings are `unpaid` with `amount` and
  `currency` (`KIT_PRICE` / `KIT_CURRENCY` override the use case's price); join answers `402 payment_required` until
  `POST /api/kit/bookings/{id}/pay` marks it paid. `payment.mode: "products"` (live shopping, fundraising):
  `GET /api/kit/products`, `POST /api/kit/orders` (quantity 1-10, an `orderToken` whose hash is stored),
  `GET /api/kit/orders/{id}` with `X-Order-Token`. No `STRIPE_SECRET_KEY`: test payments, paid at once, and the pages
  say "Test payment: no money is taken". With it: a Stripe Checkout Session (`checkoutUrl`); `POST /api/webhooks/stripe`
  (`STRIPE_WEBHOOK_SECRET`) or, without webhooks, reading the booking or order asks Stripe and marks it paid.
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
The Docker image is `wordpress:7.2-php8.3-apache` with WordPress in `/var/www/wordpress` (code owned by root, read-only
for Apache, `DISALLOW_FILE_MODS`), Apache on port 8080 as `www-data`, the site address from `KIT_PUBLIC_URL`
(`WP_HOME` / `WP_SITEURL`) and WordPress keys and salts made once into the `kit-data` volume. On your own WordPress,
install the plugin at the domain root with pretty permalinks (Settings › Permalinks, any choice but "Plain"); the
plugin's pages and API then answer at `/`, `/book`, `/host` and `/api/kit/*`.
