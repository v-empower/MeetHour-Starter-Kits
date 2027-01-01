# JavaScript / HTML (Node.js) web stack

The kit for developers who want the least code between them and Meet Hour: **plain HTML pages with vanilla
JavaScript modules**, rendered in the browser. No framework, no bundler, no build step: each page is an HTML file and
one ES module that calls the kit API with `fetch` and draws the page with small render functions and template
literals. A small Node.js (Express 5) server holds the kit API (`contract/kit-api.md` 1.1), the webhooks, the Meet Hour
and Stripe calls and the store, and serves the pages. It works with every theme and use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev        # node --watch server.js, http://localhost:8080 (PORT to change it)
npm start          # without the file watcher
npm test           # node --test: the server, and every page in jsdom for every theme × use case
npm run check      # syntax check of the server, the page scripts and the tests
```
Edit a page script and reload the browser: nothing to build. Without Docker the server reads the kit folder's `.env`
(`../.env`, the file docker compose uses) after this folder's own `.env`; variables already set in the environment win.
Change the use case or theme while developing with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the
portal: `node scripts/verify/mock-demo-token.mjs 3399` in the starter kits repository and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack javascript` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`public/themes/`) into this folder first.

## How a page works
1. The server answers `/book` with `pages/book.html`. It adds only this kit's `<head>` lines (`src/pages.js`): the title,
   the theme colours for light and dark, and the answer of `GET /api/kit/config` as JSON (theme, use case, texts,
   payments), so the page can draw at once.
2. The page runs its module: `import { start } from '/js/pages/book.js'; start();`.
3. `start()` reads the config (`config()` in `public/js/kit.js`: from the page, or `GET /api/kit/config`), draws the
   header and footer (`layout.js`) and the page with `` html`...` `` (every `${value}` is escaped), then calls the kit
   API (`api('/api/kit/slots?date=…')`, `api('/api/kit/bookings', { method: 'POST', … })`) and draws the answers.

| Page | HTML | Script |
|---|---|---|
| Home (theme hero, shop for use cases that sell, features, how it works) | `pages/home.html` | `public/js/pages/home.js` |
| Booking (free times, timetable, registration or queue, by flow) | `pages/book.html` | `public/js/pages/book.js` |
| Waiting room (payment step, check-in, demo note) | `pages/waiting.html` | `public/js/pages/waiting.js` |
| The guest's meeting (and the shop under it) | `pages/visit.html` | `public/js/pages/visit.js` |
| Host dashboard (sign in; waiting and upcoming with Admit, Start and Observe silently; new sessions; orders; Meeting settings; webhooks; contacts; recordings; plan badge) | `pages/host.html` | `public/js/pages/host.js`, `public/js/host-settings.js` |
| The host's meeting, and `/observe` (the silent observer) | `pages/host-session.html` | `public/js/pages/host-session.js` |
| Not found (HTTP 404) | `pages/404.html` | `public/js/pages/not-found.js` |

Shared modules in `public/js/`: `kit.js` (kit API calls, config, `html`, texts, times, money, icons), `layout.js`
(header, footer, light / dark switch), `meeting.js` (the Meet Hour External API embed), `payment.js` (the payment
step), `shop.js` (the shop panel), `feather.js` (the icons the dashboard themes name). `public/css/kit.css` is the same
stylesheet as the other kits, so the pages look the same as the Laravel and Node.js (Express) kits, light and dark.

The host code stays on the server: signing in (`POST /api/kit/host/login`) sets an httpOnly cookie, and the page never
holds the code or a host token. Guests keep their private booking token in the link (`?t=`) and on this device.

## Layout
| Path | What |
|---|---|
| `server.js` | Entry point: reads `.env`, listens on `HOST` (0.0.0.0) and `PORT` (8080) |
| `src/app.js` | The Express app: browser files (`public/`), `/api` (kit API and webhooks), pages, the 404 page |
| `src/pages.js` | Sends `pages/*.html` with this kit's `<head>` lines |
| `src/api.js` | Every `/api/kit/*` route, `/api/webhooks/meethour`, `/api/webhooks/stripe`; errors as `{ error, message }` |
| `src/service.js` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `src/meethour.js` | **The Meet Hour client**: access token, schedule meeting / webinar (`ghost_owner` for the silent observer), Generate JWT for app users (`ui_config` with `applyMeetingSettings`), webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/stripe.js` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/conference.js` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `src/kit.js`, `src/theme.js` | Theme and use case from `kit.config.json` / `.env`; theme colours as CSS variables (light and dark) |
| `src/store.js` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `pages/`, `public/` | The pages, their scripts, `kit.css` and the theme photos (`public/themes/`) |
| `test/` | `node --test`: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, the HTTP routes and pages, and every page in jsdom for all 414 theme × use case kits (`browser.test.js`: book, pay, wait, join with tokens by role, orders, observer, webhooks) |

The server files (`src/` except `pages.js`, and the server tests) are the Node.js (Express) kit's; keep them in step
with it.

## Meet Hour
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer), loaded by
  `public/js/meeting.js`: `conference.toolbar` goes in `configOverwrite.toolbarButtons`, `conference.config` in
  `configOverwrite`.
- REST calls are plain `fetch` calls in `src/meethour.js` (the server API services of `meet-hour-react-web-sdk` do not
  load in Node.js without a bundler).
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts;
  the role comes from the kit's records (host sign-in, booking token), never from the browser.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here (non-root user, health check on `/api/kit/health`,
`0.0.0.0:8080`) and keeps the store in the `kit-data` volume (`/app/data`).
