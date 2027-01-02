# Flutter Web web stack

The kit's pages are one **Flutter web app** (`app/`, Dart), built with `flutter build web` and rendered in the browser.
A small **Node.js (Express 5)** server serves them and implements the kit API (`contract/kit-api.md` 1.1) on the same
origin, so the pages call `/api/kit/*` with no CORS. Every theme and use case in `kit/catalog.json` works; the pages get
the theme, the use case and all their texts from `GET /api/kit/config`.

## Run it
```bash
npm install
npm run build      # cd app && flutter pub get && flutter build web --release --no-web-resources-cdn
npm run dev        # node --watch server.js, http://localhost:8080 (PORT to change it)
npm start          # without the file watcher
npm test           # node --test: the kit API, webhooks, payments, Meet Hour calls, the pages
cd app && flutter test   # widget tests: every page, every theme × use case, light and dark
```
Requirements: Flutter 3.50 or newer and Node.js 22 or newer. After changing `app/`, run `npm run build` again and
reload the page (the server serves `app/build/web`).

Without Docker the server reads the kit folder's `.env` (`../.env`, the file docker compose uses) after this folder's
own `.env`; variables already set in the environment win. Change the use case or theme while developing with
`KIT_USE_CASE=<key>` / `KIT_THEME=<key>`. Demo joins without the portal: `node scripts/verify/mock-demo-token.mjs 3399`
in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

In the starter kits repository, `node scripts/create-kit.mjs --in-place --stack flutter-web` writes `kit/catalog.json`,
`kit.config.json` and the theme photos (`public/themes/`) into this folder first.

## Layout
| Path | What |
|---|---|
| `server.js` | Entry point: reads `.env`, listens on `HOST` (0.0.0.0) and `PORT` (8080) |
| `src/app.js` | The Express app: static files, `/api` (kit API and webhooks), the Flutter build, the pages |
| `src/pages.js` | Every page address (`/`, `/book`, `/visit/<id>/waiting`, `/visit/<id>`, `/host`, `/host/session/<id>`) answers the app's `index.html` with the page title, the theme colours (light and dark), a loading screen and the page text for browsers without JavaScript; unknown addresses answer it with 404 (the app shows the themed "not found" page) |
| `src/api.js` | Every `/api/kit/*` route, `/api/webhooks/meethour`, `/api/webhooks/stripe`; errors as `{ error, message }` |
| `src/service.js` | The kit's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, silent observer, webhooks |
| `src/meethour.js` | **The Meet Hour client**: access token, schedule meeting / webinar (`ghost_owner` for quality review), Generate JWT for app users with `ui_config.applyMeetingSettings`, webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/stripe.js` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/conference.js` | Conference UI Settings and Config Settings for every join (use case preset → theme colours → kit.config.json → host choice) |
| `src/kit.js`, `src/theme.js`, `src/store.js` | Theme and use case from `kit.config.json` / `.env`; theme colours; the JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`) |
| `public/css/kit.css` | The other server-rendered kits' stylesheet, used by the loading screen and the no-JavaScript text |
| `app/lib/` | The pages: `app.dart` (kit, light / dark), `router.dart` (the address bar is the route), `pages/` (home, book, waiting room with the payment step, the meeting, shop, host dashboard with tabs and Meeting settings, the host's meeting and Observe silently, 404), `widgets/` (the look of `kit.css`), `api/` (kit API client), `theme.dart` (the same colour maths as `src/theme.js`) |
| `app/lib/platform/` | What needs the browser: `meeting_web.dart` (the embedded meeting), `browser_web.dart` (localStorage, Stripe Checkout, `Intl` times and money in `KIT_TIMEZONE`); `*_stub.dart` stand in for them in `flutter test` |
| `app/web/index.html` | The page template (`src/pages.js` fills in `<!--kit:head-->` and `<!--kit:body-->`) |
| `test/` | `node --test`: kit logic, live-mode Meet Hour calls with a fake HTTP client, Stripe, the HTTP routes and pages |
| `app/test/` | `flutter test`: the pages' behaviour, `matrix/` (every theme × use case, light and dark, 390 and 1280 px), `overflow_test.dart` (the overflow use cases at 390 to 1920 px) |

The server's `src/`, `test/` (pages aside) and `public/css/kit.css` are the Node.js (Express) stack's; keep them in
step with `stacks/web/node-express` when the kit API changes.

## The pages
The same pages, texts and look as the Laravel kit (`kit.css` in Flutter widgets): the home page (theme photo and texts,
shop where the use case sells, features, "How it works"), booking per flow (free times, timetable, registration,
queue), the waiting room (polls every 4 seconds; payment step for paid bookings; the demo note), the meeting, the host
dashboard (sign in with the host code; waiting and upcoming with Admit, Start and Observe silently; new classes and
webinars; Orders, Meeting settings, Webhooks, Contacts, Recordings; `?tab=` opens one; the plan badge and "Scheduled on
Meet Hour" in live mode), light and dark (the browser's setting, or the header switch, kept in `localStorage`
`kit-scheme`). Booking and order tokens stay in `localStorage` like the other web kits; the host session stays on the
server (an httpOnly cookie set by `POST /api/kit/host/login`), so the page never holds a host token.

## Meet Hour
- People join as app users (`app_user_id` = `host`, `guest-<booking id>` or `observer`), never as Meet Hour contacts;
  the server decides the role from its own records.
- **The meeting embed** is the Meet Hour External API script (`scriptUrl` + `apiKey` of the join answer) inside a
  Flutter `HtmlElementView` (`app/lib/platform/meeting_web.dart`, `package:web`): `configOverwrite` =
  `join.conference.config` with `toolbarButtons` = `join.conference.toolbar`, `interfaceConfigOverwrite.TOOLBAR_BUTTONS`
  too, `jwt`, `pcode`, `readyToClose` to leave. The `meet_hour` Flutter package's web support is not used: its web
  plugin subclasses `MeetHourExternalAPI` when the app starts, so the script has to be in `index.html` before the app
  (it cannot load the join answer's `scriptUrl`), and it finds its element by a fixed id.
- REST calls are plain `fetch` calls in `src/meethour.js` on the server.

## Fonts and overflow checks
Flutter draws the pages on a canvas (CanvasKit, served by the kit itself). It loads the Roboto font, and fallback
fonts for other scripts, from Google Fonts (`fonts.gstatic.com`) the first time; to host them yourself, add the fonts to
`app/` and set `fontFallbackBaseUrl` in a custom `web/flutter_bootstrap.js`. The page's text, headings, links and
buttons are also in the DOM (Flutter's semantics tree, on from the start) for screen readers; the text of buttons,
links and headings is a node of its own there (`ownNode` in `app/lib/widgets/ui.dart`), so Flutter does not clip it to
the button's box. `scripts/verify/overflow.mjs` measures that DOM, not the canvas: it cannot see drawn text or boxes
sticking out. The layout itself is checked by the widget tests (any Flutter overflow fails them) at 390 to 1920 px,
light and dark, and by screenshots.

## Docker
`docker compose up` in the kit folder builds the `Dockerfile` here: Flutter (from its git tag, 3.50.1) builds the pages,
then a Node.js 22 image runs the server as a non-root user with a health check on `/api/kit/health`, listening on
0.0.0.0:8080, and keeps the store in the `kit-data` volume (`/app/data`). The first build downloads Flutter and takes a
few minutes.
