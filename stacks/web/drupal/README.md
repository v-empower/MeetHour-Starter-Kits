# Drupal web stack (developer notes)

The Drupal web part of a Meet Hour starter kit: a Drupal 11 module, `meethour_kit`, with the kit's pages, the kit API
(`contract/kit-api.md`, contract **1.1**) and the Meet Hour and Stripe calls, plus a ready Drupal in Docker. The module
is plain Drupal: routes in `meethour_kit.routing.yml` at the contract's paths, controllers that answer JSON or whole
pages, services in `meethour_kit.services.yml`, Twig templates, tables declared with `hook_schema()` and Drupal's HTTP
client (Guzzle) for Meet Hour and Stripe. It needs no contributed module. The kit's own README comes from
`scripts/create-kit.mjs`; this file is for people working on the stack.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack drupal   # from the repository root: catalog, photos, kit.config.json
node scripts/create-kit.mjs --theme clinic --use-case telehealth --web drupal --mobile react-native --out out/drupal
cd out/drupal && cp .env.example .env && docker compose up --build   # http://localhost:8080, host dashboard at /host
```
The first start installs Drupal with Drush (minimal profile, SQLite in the `kit-data` volume) and enables the module;
there is no setup screen. The Drupal admin account (`/user/login`) is not needed for the kit: its user name comes from
`DRUPAL_ADMIN_USER`, and an empty `DRUPAL_ADMIN_PASSWORD` gets a random password that Drush prints once in
`docker compose logs web`. Later starts run the database updates and rebuild the caches, so a rebuilt image and the
kept database agree. `docker compose down -v` starts again from nothing.

Tests (PHPUnit unit and kernel tests, the way Drupal tests modules) and the Drupal coding standards (`phpcs.xml.dist`,
drupal/coder) run inside the official Drupal image, which has the Drupal codebase the kernel tests need:
```bash
cd stacks/web/drupal
docker run --rm -v "$PWD":/app -w /app drupal:11.5-php8.4-apache sh docker/run-tests.sh
```
`docker/run-tests.sh` copies the module into the image's Drupal, adds `drupal/core-dev` for that Drupal release, runs
`phpcs` and then `phpunit -c web/core` with SQLite. In a Drupal project of your own (with `drupal/core-dev`):
`SIMPLETEST_DB=sqlite://localhost//tmp/kit.sqlite vendor/bin/phpunit -c web/core web/modules/custom/meethour_kit`.

Demo tokens without the portal: `node scripts/verify/mock-demo-token.mjs 3399` and
`MEETHOUR_DEMO_TOKEN_URL=http://host.docker.internal:3399` in the kit's `.env`.

## Settings
Every setting of `contract/kit-api.md` › Environment (`MEETHOUR_CLIENT_ID`, `HOST_ACCESS_CODE`, `KIT_THEME`,
`STRIPE_SECRET_KEY`, ...) is read from the environment first, then from `settings.php`:
```php
$settings['meethour_kit']['MEETHOUR_CLIENT_ID'] = '...';
$settings['meethour_kit']['KIT_THEME'] = 'clinic';
```
In Docker the kit folder's `.env` is the environment (`env_file` in `docker-compose.yml`). `kit.config.json` (theme,
use case, brand, Meeting settings from the Meet Hour Studio, products) is read from the module folder, else from the
folder above it (`web/kit.config.json` while developing); the Docker image copies `web/kit.config.json` into the module.

The kit's data lives in the Drupal site's own database, in five tables declared in `meethour_kit.install`
(`meethour_kit_sessions`, `_bookings`, `_orders`, `_webhook_events`, `_settings`), through Drupal's database API, so the
same code runs on SQLite, MySQL / MariaDB and PostgreSQL. Uninstalling the module drops them.

## How Drupal serves the kit
- **Routes.** `meethour_kit.routing.yml` has the pages (`/kit`, `/book`, `/visit/{id}`, `/visit/{id}/waiting`, `/host`,
  `/host/session/{id}`, `/host/session/{id}/observe`, the theme photos at `/themes/{key}.jpg`) and every kit API route
  (`/api/kit/*`, `/api/webhooks/meethour`, `/api/webhooks/stripe`). Installing the module makes `/kit` the site's front
  page (`system.site:page.front`), so `/` is the kit's home; uninstalling puts the previous front page back. Every
  route has `no_cache`, so Drupal's page cache never keeps a kit answer.
- **Host sign-in.** The kit's own host code, separate from Drupal accounts: `POST /api/kit/host/login` sets the
  httpOnly `kit_host` cookie (a hash of the code), mobile apps send `X-Host-Code`. Host routes carry the requirement
  `_meethour_kit_host` (`src/Access/HostAccessCheck.php`); sign-in tries are limited with Drupal's flood control.
- **Errors.** `src/EventSubscriber/KitExceptionSubscriber.php` answers kit errors as `{ error, message }` with the
  contract's status codes (401 `host_auth`, 404 `not_found` for unknown API routes, 502/503 for Meet Hour, 500 `server`).
  Paths outside `/api/` keep Drupal's own error pages.
- **Pages.** Controllers render whole documents from the module's Twig templates (`templates/*.html.twig`, namespace
  `@meethour_kit`) with Drupal's `twig` service: the kit's look in every theme, light and dark, the same in every
  Drupal site, not wrapped in the active Drupal theme. Template helpers are named `kit_*` (`kit_icon`, `kit_fill`,
  `kit_asset`, `|kit_money`, `|kit_json`) so they never clash with Drupal's own Twig functions. `assets/` holds
  `kit.css` and the page scripts: the same files as the Laravel stack (plain JS, no build step).

## Where things are
| Path | What |
|---|---|
| `meethour_kit/meethour_kit.info.yml`, `.routing.yml`, `.services.yml` | The module, its routes and services (autowired, named by class) |
| `meethour_kit/meethour_kit.install` | `hook_schema()` (the kit's tables), the front page on install and uninstall |
| `meethour_kit/src/Controller/` | `KitApiController` (public API), `HostApiController`, `WebhookController`, `PageController` |
| `meethour_kit/src/Kit/KitService.php` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `meethour_kit/src/Kit/MeetHour.php` | Meet Hour API v1.2: access token, schedule meeting (`ghost_owner` for observer use cases), getjwt for app users, webinar calls, contacts, recordings, demo token, `X-Signature` |
| `meethour_kit/src/Kit/Stripe.php` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `meethour_kit/src/Kit/Conference.php` | Conference UI / Config Settings layering, the ghost toolbar |
| `meethour_kit/src/Kit/Kit.php`, `KitEnv.php` | Theme, use case, settings (environment, `settings.php`), payment, products |
| `meethour_kit/src/Kit/Store.php` | The kit's tables through Drupal's database API |
| `meethour_kit/src/Access/`, `src/EventSubscriber/` | The host code requirement, errors as JSON |
| `meethour_kit/src/Twig/`, `templates/`, `assets/` | Pages: Twig templates, the `kit_*` Twig helpers, `kit.css` and the page scripts |
| `meethour_kit/tests/src/Unit/`, `tests/src/Kernel/` | PHPUnit: unit tests of the helpers and the Stripe client; kernel tests send requests through Drupal's HTTP kernel with the HTTP client faked (`FakeHttp.php`), nothing is ever sent to Meet Hour or Stripe |
| `Dockerfile`, `docker/` | The ready Drupal: Apache on 8080 as `www-data`, Drush install on the first start (`docker/kit-entrypoint.sh`), `docker/settings.php`, the test runner |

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
  session's meeting. Every getjwt is for an app user (`host`, `guest-<booking id>`) with `ui_config` carrying
  `applyMeetingSettings: "true"`, never a contact. Demo bookings say nothing is scheduled ahead (`copy.demo.booked`);
  in live mode the host dashboard marks sessions with a Meet Hour meeting (`copy.demo.scheduled`).
- **Plans**: in live mode Meet Hour's code 1181 becomes `402 { error: "plan_required", plan, message }`; the host
  dashboard shows the Webinar plan badge for webinar-plan use cases.

## Serving it
The Docker image is `drupal:11.5-php8.4-apache` with Drush added, the code owned by root (read-only for Apache), Apache
on port 8080 as `www-data`, and everything Drupal writes in the `kit-data` volume (`/var/lib/meethour-kit`: the SQLite
database, public files, a hash salt made on the first start, the config sync folder). `docker/settings.php` reads them;
set `DRUPAL_TRUSTED_HOST_PATTERNS` for a public site. On your own Drupal 11 site, put the module in
`web/modules/custom/meethour_kit` with `kit.config.json`, enable it (`drush pm:install meethour_kit`) and keep Drupal
at the domain root: the kit's pages and the mobile app call `/api/kit/*` there. Its pages and API then answer at `/`,
`/book`, `/host` and `/api/kit/*`, next to Drupal's own pages.
