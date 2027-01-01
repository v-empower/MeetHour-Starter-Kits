# jQuery (Node.js) web stack

The kit's web app as plain HTML pages that **jQuery 3** renders in the browser, and the kit API on a small Node.js
server (Express 5, plain JavaScript, no build step). The pages call the kit API with `$.ajax` on the same origin (no
CORS); their texts and the theme come from `GET /api/kit/config`. It implements `contract/kit-api.md` (1.1) and works
with every theme and use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev        # node --watch server.js, http://localhost:8080 (PORT to change it)
npm start          # without the file watcher
npm test           # node --test: the server, and every page run in jsdom for every theme × use case
npm run check      # syntax check of the server, the tests and the page scripts
```
Without Docker the server reads the kit folder's `.env` (`../.env`, the file docker compose uses) after this folder's
own `.env`; variables already set in the environment win. Change the use case or theme while developing with
`KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the portal: `node scripts/verify/mock-demo-token.mjs 3399`
in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack jquery` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`public/themes/`) into this folder first.

## How a page works
1. The server sends the page's HTML file from `pages/` and fills in only its `<head>`: the title with the app name, the
   description, the share preview (the theme's headline, text and photo) and the theme colours for light and dark
   (`src/pages.js`), so the first paint already has the theme.
2. `public/js/kit.js` asks `GET /api/kit/config` for the mode, app name, theme, use case (flow, texts, payments,
   observer ...) and time zone, fills in the header and footer, and runs the page's own script with it
   (`Kit.page(function (kit) { ... })`).
3. The page script builds its content with jQuery and calls the kit API: `book.js` loads free times or sessions and
   books, `waiting.js` polls the booking (check-in, the payment step), `visit.js` asks for a join token and embeds the
   meeting, `host.js` runs the host dashboard, `shop.js` sells products.

Strings from the kit API always go into the page as text (`Kit.el` builds elements with `$('<tag>', attributes)` and
adds text nodes), never as HTML.

## Layout
| Path | What |
|---|---|
| `server.js` | Entry point: reads `.env`, listens on `HOST` (0.0.0.0) and `PORT` (8080) |
| `src/app.js` | The Express app: static files, `/api` (kit API and webhooks), the pages, the 404 page |
| `src/pages.js` | Page addresses → `pages/*.html`, and the head the server fills in |
| `src/api.js` | Every `/api/kit/*` route, `/api/webhooks/meethour`, `/api/webhooks/stripe`; errors as `{ error, message }` |
| `src/service.js` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `src/meethour.js` | **The Meet Hour client**: access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/stripe.js` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/conference.js` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `src/kit.js`, `src/theme.js` | Theme and use case from `kit.config.json` / `.env`; theme colours as CSS variables (light and dark) |
| `src/store.js` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `pages/*.html` | The pages: home, book, waiting room, meeting, host dashboard, host / observer meeting, 404 |
| `public/js/vendor/jquery-3.8.0.min.js` | jQuery, served by the kit (no CDN) |
| `public/js/kit.js` | Shared by every page: the kit API call, the config, texts, times and amounts, icons, the light / dark switch, the payment step, the meeting embed |
| `public/js/*.js` | One script per page (`home`, `book`, `waiting`, `visit`, `host`) and the shop (`shop.js`); `feather.js` holds the Feather icons |
| `public/css/kit.css` | The styles, the same as the other kit stacks (Laravel's `kit.css`) |
| `test/` | `node --test`: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, the HTTP routes; `dom.js` runs pages in jsdom with their jQuery against the app; `matrix.test.js` uses every page for all 414 theme × use case kits |

The server (`src/` except `pages.js` and `app.js`) and its tests are the Node.js (Express) stack's, kept in step with it.

## Meet Hour
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer), loaded by
  `public/js/kit.js`. The toolbar goes in `configOverwrite.toolbarButtons` (the conference drops
  `interfaceConfigOverwrite.TOOLBAR_BUTTONS` from an iframe; it is sent too), the Config Settings in `configOverwrite`.
- REST calls are plain `fetch` calls on the server (`src/meethour.js`); the page never calls Meet Hour itself.
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts.
- The host signs in with the host code on the server, which keeps the sign-in in an httpOnly cookie: the page never
  holds the host code.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here (non-root user, health check on `/api/kit/health`,
port 8080) and keeps the store in the `kit-data` volume (`/app/data`).
