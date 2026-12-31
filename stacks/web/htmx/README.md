# htmx web stack

The kit's web app and kit API in one small Node.js 22 server ([Hono](https://hono.dev) on `@hono/node-server`, plain
JavaScript, no build step). The pages are HTML rendered on the server; [htmx](https://htmx.org) 2 (vendored in
`public/js/htmx.min.js`, no CDN) asks the server for HTML fragments and swaps them in, so the pages need no page
scripts of their own. The kit API at `/api/kit/*` still answers JSON, exactly as `contract/kit-api.md` (1.1) says, for
the mobile apps. Works with every theme and use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev        # node --watch server.js, http://localhost:8080 (PORT to change it)
npm start          # without the file watcher
npm test           # node --test with supertest and jsdom
npm run check      # syntax check of the server, the tests and the browser scripts
```
Without Docker the app reads the kit folder's `.env` (`../.env`, the file docker compose uses) after this folder's
own `.env`; variables already set in the environment win. Change the use case or theme while developing with
`KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the portal: `node scripts/verify/mock-demo-token.mjs 3399`
in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack htmx` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`public/themes/`) into this folder first.

## Layout
| Path | What |
|---|---|
| `server.js` | Entry point: reads `.env`, serves the app on `HOST` (0.0.0.0 in Docker) and `PORT` (8080) |
| `src/app.js` | The Hono app: kit API, webhooks, pages, the files in `public/`, the themed 404 |
| `src/routes/api.js` | **The kit API**: every `/api/kit/*` route of the contract (JSON, `Cache-Control: no-store`, errors as `{ error, message }`), host sign-in (`kit_host` cookie or `X-Host-Code`), `/api/webhooks/meethour` and `/api/webhooks/stripe` |
| `src/routes/pages.js` | **The pages and their htmx fragments** (see below) |
| `src/views/*.js` | The templates: plain functions returning HTML from the `html` tagged template in `src/views/html.js` (every value escaped). `layout.js` (the frame), `home.js`, `book.js`, `waiting.js`, `visit.js` (guest, host and observer meetings), `host.js` (the dashboard), `shop.js`, `parts.js` (payment step, join problems, the meeting slot) |
| `src/lib/service.js` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `src/lib/meethour.js` | **The Meet Hour client**: access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/lib/stripe.js` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/lib/conference.js` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `src/lib/kit.js`, `src/lib/theme.js` | Theme and use case from `kit.config.json` / `.env`; theme colours as CSS variables (light and dark) |
| `src/lib/store.js` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `public/css/kit.css`, `public/js/kit.js` | The Laravel kit's styles and browser helpers, unchanged (theme switch, the meeting embed) |
| `public/js/meeting.js` | The only page script: mounts the Meet Hour meeting when htmx swaps in a meeting slot |
| `test/` | `node --test` + supertest: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, tokens by role, the HTTP routes, every page, every theme × use case; `test/hx.js` plays htmx with jsdom so the tests click through the pages' hx- attributes |

## How the pages use htmx
Each page is a whole document from `src/routes/pages.js`; the parts that change are fragments of the same views:
- **Booking** (`/book`): a day, a time or a session asks for the picker again with that choice pressed
  (`GET /book/picker`); the form posts to `POST /book`, which answers the details card with its error (HTTP 422) or
  sends the browser to the waiting room (`HX-Redirect`).
- **Waiting room** (`/visit/{id}/waiting?t=<token>`): the status box polls `GET /visit/{id}/waiting/status` every 4
  seconds with a hash of what it shows and gets `204` while nothing changed (the page and the keyboard focus stay); when
  the host admits the guest the answer opens the meeting page. Check-in and the payment step post fragments too.
- **Meeting** (`/visit/{id}`, `/host/session/{id}`, `/host/session/{id}/observe`): the page posts the join as soon as
  it loads (`hx-trigger="load"`); the answer is the meeting slot (the join answer in `data-join`), the payment step of an
  unpaid booking, or why the meeting could not open. `public/js/meeting.js` embeds the meeting with the External API
  script (`configOverwrite.toolbarButtons` = the join's toolbar).
- **Host dashboard** (`/host?tab=...`): sign-in form, tabs that swap `#host-body`, lists that poll every 5 seconds
  (`204` when unchanged), Admit, new sessions, Meeting settings with a live preview, webhooks, contacts, recordings,
  orders. Errors of host actions land above the tabs (`HX-Retarget`).
- **Shop** (live shopping, fundraising): Buy posts `POST /shop/orders`; this browser's orders (id and private order
  token) are kept in an httpOnly cookie. With Stripe the answer opens Stripe Checkout and the box checks the orders
  again for a minute after the buyer comes back.

The guest's booking token travels as `?t=` on the page and as `X-Booking-Token` (`hx-headers`) on its fragments, the
same header the kit API takes. `htmx-config` (in the page head) swaps 422 answers, keeps no page copies in
`localStorage` and allows no inline script evaluation. The pages need JavaScript (htmx and the meeting embed); the kit
API does not.

## Meet Hour
- REST calls are plain `fetch` calls in `src/lib/meethour.js` (Node.js 22 has `fetch` built in).
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts.
  The role comes from the kit's records (booking token, host code), never from the request body.
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer).

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here (non-root user, health check on `/api/kit/health`,
`NODE_ENV=production`, listening on 0.0.0.0:8080) and keeps the store in the `kit-data` volume (`/app/data`).
