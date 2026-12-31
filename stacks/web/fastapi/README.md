# FastAPI web stack (developer notes)

The FastAPI web part of a Meet Hour starter kit: server-rendered pages (Jinja2), the kit API
([`contract/kit-api.md`](../../../contract/kit-api.md), contract **1.1**) and the Meet Hour and Stripe calls. FastAPI
with Uvicorn, Python 3.11–3.13 (the Docker image uses 3.13), Pydantic models for the request bodies, SQLite through
Python's own `sqlite3`, HTTPS with `httpx`. The kit's own README is written by `scripts/create-kit.mjs`; this file is
for people working on the stack. In a kit this folder is `web/`.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack fastapi   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/fastapi
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000                # http://localhost:8000, host dashboard /host (code "demo")
python -m pytest
```
The kit API's docs (OpenAPI, from the routes and models) are at http://localhost:8000/api/docs. Change the use case or
theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo tokens without the portal:
`node scripts/verify/mock-demo-token.mjs 3399` and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`. Without a local
Python, run the tests the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app python:3.13-slim sh -c 'pip install -q --root-user-action=ignore -r requirements-dev.txt && python -m pytest'
```
Docker (in a kit): `docker compose up` builds the `Dockerfile` here: Uvicorn on `0.0.0.0:8000` as a non-root user, a
`HEALTHCHECK` on `/api/kit/health`, data in the `kit-data` volume (`/app/data`).

Settings: the kit's `.env` values (`contract/kit-api.md` › Environment) from the environment; without Docker the app
also reads this folder's `.env` and the kit folder's `.env` one level up (next to `docker-compose.yml`), the way docker
compose reads it (`app/envfile.py`; values already set win). `KIT_DB_PATH` moves the SQLite file.

## Where things are
| Path | What |
|---|---|
| `app/main.py` | The entry point: `uvicorn app.main:app` |
| `app/__init__.py` | `create_app()`: the routers, errors as `{ error, message }` under `/api` (the themed 404 page elsewhere), `Cache-Control: no-store` on the API, `public/` served at the site root, the API docs at `/api/docs` |
| `app/routers/kit.py` | The public kit API (`/api/kit/*`): health, config, slots, sessions, bookings, join, pay, products, orders |
| `app/routers/host.py` | The host API (`/api/kit/host/*`): sign-in (cookie or `X-Host-Code`), overview, admit, join, observe, contacts, recordings, webhook test, Meeting settings |
| `app/routers/webhooks.py` | The receivers: `/api/webhooks/meethour` (`X-Signature`) and `/api/webhooks/stripe` (`Stripe-Signature`), on the raw body |
| `app/routers/pages.py`, `app/templates/` | The pages (ported from the Laravel Blade views) with `Jinja2Templates`: theme CSS variables inline, Feather icons, the `#kit-data` JSON for the page scripts |
| `app/models.py` | The request bodies as Pydantic models (forgiving: they never refuse a body; the service checks the rules) |
| `app/deps.py` | Dependencies: the host sign-in, the booking and order tokens, the kit's own address |
| `app/service.py` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `app/meethour.py` | **The Meet Hour client** (API v1.2): access token (kept until it expires), schedule meeting (`ghost_owner` for observer use cases), getjwt for app users (never contacts), webinar calls, contacts, recordings, demo token, `X-Signature` |
| `app/payments.py` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `app/httpclient.py` | The one `httpx.Client` every outgoing call uses (tests swap in a mock transport) |
| `app/conference.py` | Conference UI / Config Settings layering, the host's Meeting settings, the ghost toolbar, mobile feature flags |
| `app/kitconfig.py` | Theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`), My brand, the environment, demo or live mode, payment and products |
| `app/theme.py` | Theme tokens (light and dark), the same maths as the other stacks (`web/nextjs/lib/theme.ts`) |
| `app/store.py` | SQLite: sessions, bookings (with payment columns), orders, webhook events, settings; tables made at the first connection |
| `public/css/kit.css`, `public/js/*.js` | The Laravel stack's files as they are (plain JS, no build step); `public/themes/` gets the 22 photos from `scripts/create-kit.mjs` |
| `tests/` | pytest with FastAPI's `TestClient`: Meet Hour, the demo token service and Stripe answer through an `httpx.MockTransport` (`tests/conftest.py`); every theme × use case renders (`test_matrix.py`) |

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
- **Sync routes on purpose**: the routes are plain `def` functions, so FastAPI runs them in its thread pool and the
  blocking SQLite and HTTPS calls never hold up the event loop. The webhook receivers are `async` only to read the raw
  body, then hand it to the service in the thread pool. One Uvicorn process is enough; with more (`--workers`), SQLite
  still keeps the data consistent (WAL, `BEGIN IMMEDIATE`), and the sign-in limit counts per process.
- **Request bodies**: the contract is forgiving (numbers count as text, a value of the wrong kind counts as missing, a
  body that is not a JSON object counts as `{}`), so the models in `app/models.py` never answer FastAPI's own 422; the
  service answers the contract's error codes. A body that is not JSON at all answers `422 { error: "invalid" }`, and
  one over 1 MB `413 { error: "too_large" }`.
- **The webhook test** posts to the server's own listening address (`127.0.0.1:$PORT`, else the port the request came
  in on); if that cannot be reached it checks the same signed body in-process.
- **CSRF**: the kit API is JSON for the pages, the mobile apps and the webhooks, so it takes no CSRF token. The host
  cookie is `SameSite=Lax` and `HttpOnly` (its value is a hash, never the code), and a change signed by the cookie must
  come from the kit's own origin when the browser sends an `Origin` header. Host sign-in is limited to 30 tries a minute.
- **Meet Hour REST API**: the kit calls it directly with `httpx`, so every body is exactly the contract's (app user
  fields for getjwt, no `contact_id`, the webinar and demo token calls); the SDK catalogue is at
  https://github.com/v-empower/MeetHour-Web-MobileSDKs.
