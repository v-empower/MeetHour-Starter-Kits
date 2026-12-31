# Meet Hour starter kit: desktop app (Tauri 2)

The kit's desktop app: the same screens as the web pages and the mobile apps (home, booking by flow, waiting room,
payment step, shop, the meeting, host dashboard, settings), on the kit's web backend (kit API 1.1, see
`contract/kit-api.md` in the starter kits repository). The meeting runs **inside the app window** with the Meet Hour
External API script, like the web kit's meeting page; no mobile SDK is involved.

- Front end: TypeScript, no framework, the web kit's stylesheet (`src/styles/kit.css`) and the theme's colours as its
  CSS variables. Screen decisions are plain functions (`src/lib/screens.ts`), so the tests cover every theme × use case.
- Rust core (`src-tauri/`): only what the window cannot or should not do itself: kit API calls (the kit's web backend
  sends no CORS headers), the server address, the camera and microphone for the meeting's own address, opening Stripe
  Checkout and the web host dashboard in the browser, and the window's Content Security Policy.
- App id `io.meethour.starterkit`; the app's name comes from `kit.config.json`.

## Install
You need Node 22.12+ and Rust (stable, https://rustup.rs). On macOS, the Xcode command line tools
(`xcode-select --install`).

```bash
cd desktop
npm install
```

## Run
Start the kit's web app first (it serves the kit API; `docker compose up` in the kit's folder), then:

```bash
npm run app          # development: Vite on port 1420 + the app window (tauri dev)
npm run dist         # the macOS app: src-tauri/target/release/bundle/macos/<name>.app
```

The app finds the web app at `apiUrl` in `kit.config.json`, else at `http://localhost:<apiPort>` (the web stack's port,
written by the kit generator). **Settings** (gear icon) changes the address on this computer; `KIT_API_URL=<address>`
in the environment overrides it for one run. The screens follow the kit server's theme, use case and name
(`GET /api/kit/config`); the copy built into the app (`kit.config.json` + `kit/catalog.json`) is used only until the
server answers.

`npm run dist` names the app after `kit.config.json` (`appName`, else the brand name of a My brand kit, else the theme's
name; `scripts/kit-conf.mjs` writes `src-tauri/tauri.kit.conf.json` for the Tauri CLI).

### Signing (macOS)
The build is unsigned: the first time, macOS asks before opening it (right-click › Open). To hand the app to others,
sign and notarise it with your Apple Developer ID:

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Company (TEAMID)"
export APPLE_ID=you@example.com APPLE_PASSWORD=<app-specific password> APPLE_TEAM_ID=TEAMID
npm run dist
```

The hardened runtime uses `src-tauri/Entitlements.plist` (camera, microphone, network). `src-tauri/Info.plist` carries
`NSCameraUsageDescription` and `NSMicrophoneUsageDescription`, the texts macOS shows when the meeting first asks.

## How the meeting opens
`POST /api/kit/bookings/{id}/join` (or the host's `/host/sessions/{id}/join`, `/observe`) answers a `join`; the app loads
`join.scriptUrl` (the External API, from `https://api.meethour.io` only) and builds the meeting in the window
(`src/lib/join.ts`, `src/screens/meeting.ts`):
`new MeetHourExternalAPI(join.domain, { roomName, jwt, pcode, apiKey, userInfo: { displayName }, configOverwrite })`
with `configOverwrite.toolbarButtons` = `join.conference.toolbar` and the Config Settings of `join.conference.config`.
Of `join.conference.featureFlags` the web meeting acts on the pre-join page and invite (they go into
`configOverwrite`); chat, raise hand and captions flags are never set, and the app never calls
`setInterfaceConfigOverride`. The silent observer starts muted, without invite, recording or streaming.

## Security
- **Content Security Policy** (`src-tauri/tauri.conf.json`): the app's own files; scripts and API from
  `https://api.meethour.io`; meeting frames from `https://meethour.io`; no inline scripts or styles, no `eval`. The page
  never calls the kit server itself: the core does (`src-tauri/src/kit_http.rs`), only that server, only under
  `/api/kit/`, only with the kit API's headers. A white-label kit whose meetings run on its own domain asks once to
  allow that domain (the app adds it to `frame-src` and restarts).
- **Camera and microphone** (`src-tauri/src/media.rs`): granted to a frame on `https://<join.domain>` while that
  meeting is open, denied to everything else. macOS asks the person once.
- Navigation stays in the app; links the meeting opens in a new window go to the system browser.
- Booking and order tokens and the host code are kept in the window's local storage, in the app's own data folder.

## Tests
```bash
npm test             # Vitest: API client, theme tokens, features, the meeting options, every theme × use case
npm run test:rust    # cargo test: settings, CSP, kit API proxy, camera / microphone rule
npm run e2e:build    # the debug app with the test control port (feature e2e)
npm run e2e          # Playwright: the real app window against e2e/kit-server.mjs
```

`test/matrix.test.ts` goes through all 22 themes + My brand × 18 use cases, in light and dark: the screen models, the
theme tokens' contrast, and the screens drawn in a DOM against a kit server built from the catalog for that cell
(booking by flow, paying, buying, the meeting's External API arguments, the host dashboard, Observe silently, the credit
line). Playwright has no Tauri driver and macOS has no WebDriver for WKWebView, so the window tests drive the real app
window through a control port that exists only in the `e2e` debug build (`src-tauri/src/e2e.rs`: run a script in the
page, snapshot the window). Snapshots go to `SHOT` (default `test-results/shots`); `KIT_SCHEME=dark` runs them dark.

## Known limits
See `limits` in `kit.stack.json` (also in the kit's README).
