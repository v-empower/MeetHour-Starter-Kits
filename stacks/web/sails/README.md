# Sails.js web stack

The kit's web app and kit API in one Sails.js 1.5 app (Node.js 22, plain JavaScript, no build step): actions in
`api/controllers`, every route in `config/routes.js`, pages rendered on the server with EJS. It implements
`contract/kit-api.md` (1.1) and works with every theme and use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev        # node --watch app.js, http://localhost:1337 (PORT to change it)
npm start          # without the file watcher
npm test           # node --test with supertest
npm run check      # syntax check of the server and the browser scripts
```
Without Docker the app reads the kit folder's `.env` (`../.env`, the file docker compose uses) after this folder's
own `.env`; variables already set in the environment win. Change the use case or theme while developing with
`KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the portal: `node scripts/verify/mock-demo-token.mjs 3399`
in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack sails` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`assets/themes/`) into this folder first.

## Layout
| Path | What |
|---|---|
| `app.js` | Entry point: reads `.env`, lifts Sails on `HOST` (0.0.0.0 in Docker) and `PORT` (1337) |
| `.sailsrc` | Hooks this kit does not use are off (ORM, sockets, pub/sub, Grunt, sessions, blueprints, i18n); files are served from `assets/` |
| `config/routes.js` | The pages, every `/api/kit/*` route of the contract, `/api/webhooks/meethour`, `/api/webhooks/stripe` |
| `config/policies.js`, `api/policies/is-host.js` | The host API needs the host code (`kit_host` cookie or `X-Host-Code`) |
| `config/http.js` | Middleware: cookies, bodies kept raw (`req.rawBody`) for the webhook signatures and read as JSON for the API, routes, then `assets/` |
| `config/views.js` | EJS with layouts; `<%= %>` escapes like the other web stacks |
| `api/controllers/KitController.js` | Public kit API: health, config, slots, sessions, bookings, waiting room, join, pay, products, orders |
| `api/controllers/HostController.js` | Host kit API: sign in, overview, sessions, admit, join, Observe silently, contacts, recordings, webhook test, Meeting settings |
| `api/controllers/WebhookController.js` | Meet Hour (`X-Signature`) and Stripe (`Stripe-Signature`) webhooks |
| `api/controllers/PageController.js` | The pages: home, book, waiting room, meeting, host dashboard, the host's and the observer's meeting view |
| `api/responses/` | `res.page()` (a page in the frame), `res.kitError()` (`{ error, message }`), the themed 404, the 500 answer |
| `api/lib/service.js` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `api/lib/meethour.js` | **The Meet Hour client**: access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `api/lib/stripe.js` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `api/lib/conference.js` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `api/lib/kit.js`, `api/lib/theme.js` | Theme and use case from `kit.config.json` / `.env`; theme colours as CSS variables (light and dark) |
| `api/lib/store.js` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `views/` | `layouts/layout.ejs` (the frame), `pages/*.ejs`, `partials/shop.ejs`, `404.ejs` |
| `assets/css/kit.css`, `assets/js/*.js` | Styles and browser scripts, the same files as the Laravel kit's `public/`; each page passes its data in `#kit-data` |
| `test/` | `node --test` + supertest: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, tokens by role, the HTTP routes, every page, and every theme × use case |

## Meet Hour
- REST calls are plain `fetch` calls in `api/lib/meethour.js` (Node.js 22 has `fetch` built in).
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts.
  The role comes from the kit's records (booking token, host code), never from the request body.
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer), loaded by
  `assets/js/kit.js`, with `configOverwrite.toolbarButtons` = the join's toolbar.

## Sails notes
- No models: the store is a small JSON file so the kit starts with nothing to set up. To use Waterline instead,
  install `sails-hook-orm` and an adapter (`sails-disk`, `sails-mysql`, `sails-postgresql`), turn `orm` on in
  `.sailsrc`, and move `api/lib/store.js` to models.
- Every kit API action is wrapped by `answer()` (`api/lib/respond.js`): it sends the action's result as JSON with
  `Cache-Control: no-store`, and any error as the contract's `{ error, message }`.
- `npm audit` reports advisories in packages Sails 1.5.18 (the latest release) pins: Express 4.22.2 (`qs`), skipper's
  `body-parser`, `compression`, and `semver` in Sails' logger. The kit reads request bodies itself (skipper's body
  parser is not mounted) and does not mount the compression middleware: compress responses in your reverse proxy.
  Update `sails` when a release moves those pins.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here (non-root user, health check on `/api/kit/health`,
`NODE_ENV=production`) and keeps the store in the `kit-data` volume (`/app/data`).
