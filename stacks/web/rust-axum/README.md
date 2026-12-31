# Rust (Axum) web stack (developer notes)

The Rust web part of a Meet Hour starter kit: server-rendered pages, the kit API
([`contract/kit-api.md`](../../../contract/kit-api.md), contract **1.1**) and the Meet Hour and Stripe calls. Axum 0.8
on tokio, [minijinja](https://docs.rs/minijinja) templates, reqwest with rustls for Meet Hour and Stripe, `hmac` +
`sha2` for the webhook signatures, `chrono-tz` for `KIT_TIMEZONE` and a JSON file store. It builds to one static
binary (musl, no OpenSSL). The kit's own README is written by `scripts/create-kit.mjs`; this file is for people
working on the stack. In a kit this folder is `web/`.

## Run and test
```bash
node scripts/create-kit.mjs --in-place --stack rust-axum   # from the repository root: kit/catalog.json, photos, kit.config.json
cd stacks/web/rust-axum
cargo run                                                    # http://localhost:8080, host dashboard /host (code "demo")
cargo test
```
Rust 1.88 or newer. `PORT` changes the port. Change the use case or theme while developing with `KIT_USE_CASE=<key>` /
`KIT_THEME=<key>`. Demo tokens without the portal: `node scripts/verify/mock-demo-token.mjs 9430` and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:9430`. Without a local Rust, run the checks the way CI does:
```bash
docker run --rm -v "$PWD":/app -w /app rust:1-alpine sh -c 'apk add --no-cache musl-dev && cargo test --release'
```
Docker (in a kit): `docker compose up` builds the `Dockerfile` here: the binary is built in `rust:1-alpine` (the
dependencies in their own cached layer) and runs in `gcr.io/distroless/static-debian12:nonroot` (no shell, user
`nonroot`) on `0.0.0.0:8080`, with a `HEALTHCHECK` that runs the binary itself (`meethour-kit --healthcheck` asks
`/api/kit/health`) and data in the `kit-data` volume (`/app/data`).

Settings: the kit's `.env` values (`contract/kit-api.md` › Environment) from the environment; without Docker the app
also reads this folder's `.env` and the kit folder's `.env` one level up (next to `docker-compose.yml`), the way docker
compose reads it (`src/envfile.rs`; values already set win). `KIT_STORE_PATH` moves the data file; `KIT_ROOT` points
at the folder with `kit/` when the binary runs from somewhere else.

## Where things are
| Path | What |
|---|---|
| `src/main.rs` | The entry point: `.env` files, the server, graceful shutdown (SIGTERM), `--healthcheck` |
| `src/api.rs` | The router: every kit API route (`/api/kit/*`), the webhook receivers (`/api/webhooks/meethour`, `/api/webhooks/stripe`) and the pages; host sign-in (cookie or `X-Host-Code`, a `route_layer` on the host routes); `Cache-Control: no-store`; unknown `/api` routes answer JSON |
| `src/service.rs` | The logic: slots, sessions, bookings, waiting room, join, payments and orders, silent observer, host dashboard, webhooks |
| `src/meethour.rs` | **The Meet Hour client** (API v1.2): access token (kept until it expires), schedule meeting (`ghost_owner` for observer use cases), getjwt for app users (never contacts), webinar calls, contacts, recordings, demo token, `X-Signature` |
| `src/stripe.rs` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `src/http.rs` | The `Transport` every outgoing call goes through (reqwest + rustls); the tests put a fake in its place |
| `src/conference.rs` | Conference UI / Config Settings layering, the host's Meeting settings, the ghost toolbar, mobile feature flags |
| `src/config.rs` | Theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`), My brand, the environment, demo or live mode, payments and products |
| `src/kit.rs` | The `Kit` every request shares: files, settings, clock, store, clients |
| `src/theme.rs` | Theme tokens (light and dark), the same maths as the other stacks (`web/nextjs/lib/theme.ts`) |
| `src/store.rs` | The JSON file store: sessions, bookings (with payment fields), orders, webhook events, settings; one lock, written with a temporary file and a rename |
| `src/pages.rs`, `templates/` | The pages (minijinja, ported from the Laravel Blade views): theme CSS variables inline, Feather icons, the `#kit-data` JSON for the page scripts |
| `static/css/kit.css`, `static/js/*.js` | The Laravel stack's files as they are (plain JS, no build step), built into the binary; `static/themes/` gets the 22 photos from the generator and is read from disk |
| `src/tests/` | `cargo test`: the router with tower's `oneshot`, Meet Hour, the demo token service and Stripe faked at the `Transport` (`mod.rs`); every theme × use case renders (`matrix.rs`) |

`kit/catalog.json`, `kit.config.json` and `static/themes/` are written by `scripts/create-kit.mjs` (git-ignored here)
and read from disk, next to the binary; the templates, CSS and page scripts are built into the binary.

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
- **The meeting embed**: `static/js/kit.js` loads the External API script from the join answer's `scriptUrl` and passes
  `conference.toolbar` as `configOverwrite.toolbarButtons` (and `interfaceConfigOverwrite.TOOLBAR_BUTTONS`),
  `conference.config` as `configOverwrite`, plus `jwt` and `apiKey`.
- **The webhook test** posts to the server's own listening address (`127.0.0.1:$PORT`); if that cannot be reached it
  checks the same signed body in-process.
- **CSRF**: the kit API is JSON for the pages, the mobile apps and the webhooks, so it takes no CSRF token. The host
  cookie is `SameSite=Lax` and `HttpOnly` (its value is a hash, never the code), and a change signed by the cookie must
  come from the kit's own origin when the browser sends an `Origin` header. Host sign-in is limited to 30 tries a minute.
- **Concurrency**: tokio serves requests on several threads; the store keeps its data behind one lock, and the checks
  before a write (a free slot, seats left) run inside the same `Store::write`, so two requests cannot both take the last
  place. Calls to Meet Hour and Stripe happen outside the lock.
- **Templates**: minijinja escapes `& < > " '` (a formatter in `pages.rs`; `none` writes nothing). The page data goes
  into `<script type="application/json">` with `<`, `>` and `&` written as `\u003c` ..., so no text can end the script.
- **Bodies**: JSON bodies and webhooks are read up to 1 MB (`413 too_large` above that).
- **Meet Hour REST API**: the kit calls it directly with reqwest, so every body is exactly the contract's (app user
  fields for getjwt, no `contact_id`, the webinar and demo token calls); the SDK catalogue is at
  https://github.com/v-empower/MeetHour-Web-MobileSDKs.
