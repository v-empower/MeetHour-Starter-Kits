# Node.js (Express) web stack

The kit's web app and kit API in one Node.js server: Express 5, plain JavaScript (ES modules, JSDoc types, no build
step), pages rendered on the server with EJS. It implements `contract/kit-api.md` (1.1) and works with every theme and
use case in `kit/catalog.json`.

## Run it
```bash
npm install
npm run dev        # node --watch server.js, http://localhost:3000 (PORT to change it)
npm start          # without the file watcher
npm test           # node --test
npm run check      # syntax check of the server and the browser scripts
```
Without Docker the server reads the kit folder's `.env` (`../.env`, the file docker compose uses) after this folder's
own `.env`; variables already set in the environment win. Change the use case or theme while developing with
`KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the portal: `node scripts/verify/mock-demo-token.mjs 3399`
in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack node-express` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`public/themes/`) into this folder first.

## Layout
| Path | What |
|---|---|
| `server.js` | Entry point: reads `.env`, listens on `HOST` (0.0.0.0) and `PORT` (3000) |
| `src/app.js` | The Express app: static files, `/api` (kit API and webhooks), pages, the 404 page |
| `src/api.js` | Every `/api/kit/*` route, `/api/webhooks/meethour`, `/api/webhooks/stripe`; errors as `{ error, message }` |
| `src/service.js` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `src/meethour.js` | **The Meet Hour client**: access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/stripe.js` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/conference.js` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `src/kit.js`, `src/theme.js` | Theme and use case from `kit.config.json` / `.env`; theme colours as CSS variables (light and dark) |
| `src/store.js` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database here |
| `src/pages.js`, `views/*.ejs` | The pages (home, book, waiting room, meeting, host dashboard) and the page frame |
| `public/css/kit.css`, `public/js/*.js` | Styles and browser scripts, the same as the other server-rendered stacks (`shop.js`, `waiting.js` and `host.js` add the 1.1 shop, payment step, orders and observer); each page passes its texts in `#kit-data` |
| `test/` | `node --test`: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, and the HTTP routes and pages with the app on a random port |

## Meet Hour
- REST calls are plain `fetch` calls in `src/meethour.js`. The server API services of `meet-hour-react-web-sdk` (2.0.5)
  are not used: that package does not load in Node.js without a bundler (it is published as ES modules with
  extensionless imports and has no server entry point), always calls `https://api.meethour.io` instead of
  `MEETHOUR_API_BASE`, and hides Meet Hour's error answers.
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts.
- The meeting embed is the Meet Hour External API script (`scriptUrl` of the join answer), loaded by `public/js/kit.js`.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here (non-root user, health check on `/api/kit/health`)
and keeps the store in the `kit-data` volume (`/app/data`).
