# Stacks: how a technology becomes a starter kit

A kit = one **web stack** (pages + its own backend implementing [`contract/kit-api.md`](../contract/kit-api.md)) + one
**mobile stack** (or desktop) calling that backend. Any web stack works with any mobile stack, so each stack is built
once, here, as a template: `stacks/<web|mobile|desktop>/<id>/`. Themes (22 + My brand) and use cases (18) are data in
`catalog/kit-catalog.json`: never hard-code a theme, a use case, a text or a colour.

Reference implementations: **`web/nextjs`** (TypeScript) and **`web/laravel`** (server-rendered PHP + vanilla JS; its
`public/css/kit.css` and `public/js/*.js` are plain files any server-rendered stack can reuse as they are; stacks whose
pages are client components (Inertia, Vue, React, Svelte islands) reuse `kit.css` and port the `js/*.js` logic into
their components, keeping the same markup and classes),
**`mobile/react-native`** and **`mobile/flutter`**.

## 1. The descriptor: `kit.stack.json`
Everything the scripts need to know about a stack. Nothing else in the repository is per stack.

```jsonc
{
  "id": "django", "kind": "web", "label": "Django", "language": "Python", "version": "5.2",
  "status": "available",            // available (verified, see 4) | building | parked (documented limit)
  "port": 8000,                     // the port the app listens on, in Docker and without (web only)
  "kitDir": "kit",                  // where kit/catalog.json goes; kit.config.json goes in the stack root
  "kitCopies": [],                  // more folders that also get catalog.json + kit.config.json (an Android assets folder, an SPA's public/)
  "photos": "static/themes",        // where the 22 theme photos go (web: served at /<photo path from the catalog>, e.g. /themes/clinic.jpg)
  "platforms": false,               // mobile: true keeps ios/ and android/ folders
  "os": "both",                     // mobile: ios | android | both (which pre-join checks a cell needs)
  "skip": [], "keep": [],           // extra paths not copied / copied although they match the default skip list (bin, build, dist, ...)
  "sdk": "Meet Hour External API script + Meet Hour REST API",   // what the kit uses (README, manifest)
  "embed": "the Meet Hour External API script (`external_api.min.js`)",
  "run": ["cd web", "python -m venv .venv && . .venv/bin/activate", "pip install -r requirements.txt", "python manage.py runserver 0.0.0.0:8000"],
  "runNote": "",                    // mobile: one paragraph under the run commands
  "test": ["cd web && pytest"],
  "client": "web/kit/meethour.py",  // the file with the Meet Hour API calls (README points there)
  "store": "SQLite (`web/data/kit.sqlite3`)",
  "env": [],                        // extra .env lines for this stack (comments + KEY=)
  "compose": { "environment": {}, "volumes": ["kit-data:/app/data"] },   // or { "file": "docker-compose.kit.yml" } for a full compose file
  "server": null,                   // frontend-only stacks: { "stack": "node-express", "from": "server", "to": "server" } copies that stack's API server in
  "ci": { "image": "python:3.13-slim", "setup": [], "steps": ["pip install -r requirements.txt", "pytest"] },   // web: runs in Docker; mobile: { "runner": "macos", "steps": [...], "android": [...] }
  "limits": []                      // known limits (README "Known limits", portal manifest); say what works and what does not
}
```

## 2. What every web stack has
- **Pages** (same content and order as `web/nextjs` and `web/laravel`; reuse Laravel's `kit.css`): home (theme hero,
  photo, steps, CTA), booking (slots / timetable / register / queue, by flow), waiting room, video visit (meeting
  embed: External API script `scriptUrl` from the join answer, `interfaceConfigOverwrite.TOOLBAR_BUTTONS` = `join.conference.toolbar`,
  `configOverwrite` = `join.conference.config`, `jwt`, `apiKey`), host dashboard (sign in with the host code; tabs:
  waiting/upcoming with Admit and Start, Meeting settings, contacts, recordings, webhooks, orders when the use case sells),
  payment step (paid bookings), shop panel (products), Observe silently (quality review). Light and dark (follow
  `prefers-color-scheme` and the theme toggle), theme tokens from the catalog, `KIT_THEME=my-brand` with `KIT_BRAND_*`.
- **Kit API**: every route of `contract/kit-api.md` (1.1), same JSON field names, same error codes.
- **Meet Hour client**: access token (kept until expiry), schedule meeting / webinar, getjwt for app users (never
  contacts, never `attend`), webinar token, contacts, recordings, demo token (`MEETHOUR_DEMO_TOKEN_URL`), Stripe Checkout
  (plain HTTPS, no SDK needed), webhook signature checks (Meet Hour `X-Signature`, Stripe `Stripe-Signature`).
- **Config**: `.env` over `kit.config.json` (`KIT_THEME`, `KIT_USE_CASE`, `KIT_BRAND_*`, `apiPort`), the catalog from
  `kit/catalog.json`. Demo mode when any of the four MEETHOUR_ account values is empty.
- **Store**: SQLite or a JSON file; no external database needed to start.
- **Dockerfile** (non-root user, `HEALTHCHECK` on `/api/kit/health`, listens on `0.0.0.0:<port>`), `.dockerignore`.
- **Tests** in the stack's usual framework: booking rules, tokens (hash only), host auth, webhook signatures (both),
  payments (test mode + Stripe with the HTTP call mocked), orders, observer, conference layering, live-mode Meet Hour
  calls with the HTTP client mocked (request bodies match the contract: app_user fields, no contact_id).
- **README.md** in the stack folder: developer notes for this stack (the kit's root README is generated).

Mobile stacks: the screens of `mobile/react-native` (home, book, waiting, visit with the Meet Hour mobile SDK, host,
settings, pay / shop / observe), theme from `GET /api/kit/config`, `apiUrl` / `apiPort` from `kit.config.json`,
`X-Host-Code` for the host, `checkoutUrl` opened in the system browser. Android uses the Meet Hour Android SDK pinned
to 5.0.25; iOS needs `GADApplicationIdentifier` in Info.plist; app id `io.meethour.starterkit`.

**Live Meet Hour only.** Every default, `.env.example`, README and test uses `https://api.meethour.io`, the
`meethour.io` conference and the live demo service `https://api.meethour.io/api/v1.2/starter-kits/demo/token`; never a
Meet Hour test or staging address.

## 3. Develop
```bash
node scripts/create-kit.mjs --in-place --stack <id> --theme clinic --use-case telehealth   # catalog, photos, kit.config.json into the stack
node scripts/verify/mock-demo-token.mjs 3399 &          # demo tokens without the portal: MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399
```
Change the use case with `KIT_USE_CASE=<key>` and the theme with `KIT_THEME=<key>` while developing.

## 4. Verified = available
A stack is `"status": "available"` only when all of this passed on a kit made by `scripts/create-kit.mjs`, recorded in
`coverage/<id>.json` on committed code (add `--record`; see [coverage/README.md](../coverage/README.md)). CI runs
`node scripts/coverage.mjs check`, which refuses an available stack with any unproven theme × use case cell:
1. `node scripts/stack.mjs ci <id>`: install, lint/typecheck where the stack has one, tests, build.
2. `node scripts/stack.mjs smoke <id> --mock --host-port <free port>`: `docker compose up` and `scripts/smoke.mjs` pass
   for **all 18 use cases**; `node scripts/stack.mjs themes <id> --host-port <free port>`: all 22 themes + My brand render.
3. Overflow: `node scripts/verify/overflow.mjs http://localhost:<port> / /book /host /visit/<id>/waiting?t=<token> /visit/<id>?t=<token>`
   (host pages with `COOKIE=kit_host=<value>`) gives **TOTAL 0** at 390/768/1024/1280/1440/1920 px, light and dark,
   for one use case of each flow (telehealth, classroom, webinar, support) plus paid-sessions, live-shopping and quality-review.
4. Screenshots (`SHOT=<scratch folder>`, never inside the repository) looked at: the theme looks like the dashboard
   theme, nothing broken, dark mode readable.
5. Mobile: the app runs on the iOS Simulator and the Android emulator against a running web kit, every screen in light
   and dark, and joining opens the Meet Hour SDK pre-join screen (demo token from the stand-in).

Where an SDK limit blocks something, ship what works, put the limit in `limits` and the stack README, and say so.
