# Angular stack (web)

The web half of a Meet Hour starter kit in Angular 22 (standalone components, signals, zoneless) with server-side
rendering (`@angular/ssr`). One Node server does everything: it hosts the kit API (`contract/kit-api.md` 1.1),
the Meet Hour and Stripe webhooks, and renders every page, so the HTML already carries the theme colours and texts.
The kit generator copies this folder into a kit as `web/` and adds `kit/catalog.json`, `kit.config.json` and the
theme photos (`public/themes/`).

## Layout
| Path | What |
|---|---|
| `src/server.ts` | The Express server: `/api/kit/*`, `/api/webhooks/meethour`, `/api/webhooks/stripe`, static files, Angular rendering |
| `src/server/kit.ts` | Theme, use case and environment (`.env` over `kit.config.json`), payments and products |
| `src/server/service.ts` | The kit API logic: slots, sessions, bookings, payments, orders, waiting room, joining, observer, host dashboard, webhooks |
| `src/server/api.ts` | The routes and the error answers of the contract |
| `src/server/meethour.ts` | **The Meet Hour client** (REST API v1.2): access token, schedule meeting / webinar, Generate JWT for app users, webinar tokens, contacts, recordings, demo token, webhook signature |
| `src/server/stripe.ts` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `src/server/conference.ts` | Conference UI Settings / Config Settings layering and the host's Meeting settings |
| `src/server/store.ts` | The JSON file store (`data/kit-store.json`, `KIT_STORE_PATH` in Docker) |
| `src/server/theme.ts` | Theme tokens (light and dark CSS variables), the same maths as the other stacks |
| `src/server/page.ts` | What each page render gets: the kit context and the page head |
| `src/app/` | The pages (`pages/`), the page frame (`app.ts`), the meeting embed, payment step, shop, icons and the light / dark switch (`components/`) |
| `src/styles.css` | The kit styles (the same rules as every web stack) |
| `test/` | Server tests (Vitest, Node) |
| `src/**/*.spec.ts` | Component tests (`ng test`, Vitest with jsdom) |

How a page is built: `src/server.ts` passes the kit context (theme, use case, texts, mode, payments) to Angular for
each request; `src/app/app.config.server.ts` writes the theme CSS and the meta description into the page head and hands
the context to the browser in the page (TransferState). The browser hydrates the server's HTML; everything that needs
the browser (the booking token in `localStorage`, polling, the meeting) runs after the first render, never on the server.

## Meet Hour SDKs
- **Meeting embed:** the Meet Hour Angular SDK `angular-meethour` (`MeetHourMeeting`, see `src/app/components/meeting.ts`).
  Version 1.0.2 declares Angular 18 as its peer; it works with Angular 22, and `package.json` `overrides` lets npm
  install it next to Angular 22. Its component reads `window`, so it is only rendered in the browser.
- **Server calls:** the Meet Hour REST API directly. The Angular SDK's `ApiService` is a browser `HttpClient` service with
  a fixed `https://api.meethour.io`; the account keys must stay on the server.

## Run
```bash
npm install
npm start                # ng serve on http://localhost:4200: pages, kit API and webhooks, with live reload
npm run build && npm run serve   # the production server (what the Docker image runs): node dist/server/server.mjs
```
Without Docker the server reads the kit folder's `../.env` (variables already set win). `PORT` (4200) and `HOST`
(0.0.0.0) choose where the production server listens. Demo tokens without the portal:
`node scripts/verify/mock-demo-token.mjs 3399` in the starter kits repository and `MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

## Test
```bash
npm test                 # ng test (components) + ng build + vitest (server, API, pages from the build)
npm run test:components  # components only
npm run test:server      # server only (needs a build for test/pages.test.ts)
npm run typecheck
```

## Joining
- Tokens by role: the host (host code) gets a moderator token, a guest (booking token) a participant token, the silent
  observer (quality review, host code) a hidden moderator token in live mode and a visible guest token in demo mode.
  Host and guests of a session join the same meeting.
- Demo mode: the meeting domain, the join link and the embed's server come from the `domain` of the demo token answer,
  not `MEETHOUR_CONFERENCE_DOMAIN`. Nothing is scheduled ahead in demo mode (the waiting room says so); live mode
  schedules on Meet Hour when a slot is booked, a queue joined, a webinar registered for, or a class / webinar created.
- Payments: Stripe Checkout when `STRIPE_SECRET_KEY` is set, test payments otherwise (`src/server/stripe.ts`,
  `/api/webhooks/stripe` checks `Stripe-Signature`).

## Notes
- Angular checks the Host header of page requests against `security.allowedHosts` (angular.json). The server renders
  pages as if requested from its own address (`127.0.0.1:<port>`), because people reach a kit by many names and the
  pages make no server-side HTTP calls while rendering; the kit API itself does not go through Angular.
- The webhook test (`POST /api/kit/host/webhook-test`) posts to the server's own listening port, never to the Host header.
- There is no `<base>` tag (fragment links such as "Skip to content" stay on the page); `deployUrl: "/"` makes the
  built files load from the site root on every page.
