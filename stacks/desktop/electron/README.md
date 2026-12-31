# Meet Hour starter kit: desktop app (Electron)

The kit's desktop app: the same screens as the kit's mobile apps, in a window on your Mac. It talks to the kit's web
app (its kit API, `contract/kit-api.md` 1.1) and opens the meeting inside its own window with the Meet Hour External
API script, the same embed as the web kit's meeting page.

- **Home**: the theme's banner, texts and steps, your recent bookings on this computer, the shop (live shopping and
  fundraising).
- **Booking** by the use case's flow: free times (one-to-one), a timetable with seats (classes, webinars) or straight
  into the queue (support). In demo mode it says that nothing is scheduled ahead.
- **Waiting room**: checks in, waits to be let in (checks every 4 seconds) and opens the meeting by itself when the host
  admits the guest.
- **Payment step** for paid bookings: test payments are paid at once; Stripe Checkout opens in your browser and the app
  asks for the booking again when you come back to it.
- **Meeting** in the app window, with the use case's toolbar; the shop opens beside it for live shopping.
- **Host dashboard**: sign in with the host code; waiting and upcoming with Admit and Start, "Scheduled on Meet Hour"
  in live mode, orders, Observe silently (quality review), the Webinar plan badge, new classes and webinars, contacts,
  recordings and the webhook test. Meeting settings open the web host dashboard in your browser.
- **Settings**: the kit server's address (with a check), light / dark.

The theme, use case and app name come from the kit server (`GET /api/kit/config`, from its `.env`); the copy packaged
in the app (`kit.config.json` + `kit/catalog.json`) is used only while the server cannot be reached.

## Run it
Start the kit's web app first (`docker compose up`, or see the kit's README), then:

```bash
cd desktop
npm install
npm start
```

The app finds the web app at `apiUrl` in `kit.config.json`, else at `http://localhost:<apiPort>` (the kit generator
writes the web stack's port there: Next.js 3000, Laravel 8000 ...). If it runs elsewhere, open Settings (gear icon)
and enter its address, for example `http://192.168.1.20:3000`.

In demo mode the host code is `demo`.

## Build the macOS app
```bash
npm run dist        # dist/<App name>-<version>-arm64.dmg and .zip
npm run dist:dir    # dist/mac-arm64/<App name>.app only (quicker)
```
The app id is `io.meethour.starterkit`; the app's name comes from `kit.config.json` (`appName`, the brand's name for
"My brand" kits, else the theme's name). The camera and microphone texts macOS shows are in
`electron-builder.config.cjs` (`NSCameraUsageDescription`, `NSMicrophoneUsageDescription`).

The build is **unsigned**: macOS asks before opening it the first time (right-click › Open, or System Settings ›
Privacy & Security › Open Anyway). To give it to other people, sign and notarise it:

1. Join the Apple Developer Program and create a **Developer ID Application** certificate; export it as a `.p12`.
2. Build with `CSC_LINK=<path or base64 of the .p12>` and `CSC_KEY_PASSWORD=<its password>` set (or have the
   certificate in your keychain and set `CSC_NAME`). The hardened runtime entitlements are in
   `resources/entitlements.mac.plist` (camera, microphone, network).
3. For notarisation set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`, and set `mac.notarize` to
   `true` in `electron-builder.config.cjs`.

Windows and Linux: the app code runs there too (Electron), but the kit sets up the macOS build only; add
electron-builder `win` / `linux` targets for those.

## Tests
```bash
npm test        # Vitest: the API client, the main process's token keeping, storage, security rules, theme tokens,
                # and every theme × every use case (test/matrix.test.js)
npm run e2e     # Playwright (Electron): the real app's windows against a stand-in kit server (test/e2e)
```
`SHOT=<folder> npm run e2e` also saves a screenshot of each screen there. The window tests replace the Meet Hour
External API script with a recorder and check what the window hands to it (room, token, API key, toolbar ...).

## How it is built
| Folder | What |
|---|---|
| `src/main/` | The main process: the window, the `app://kit` pages, the kit API calls (`service.js`), what is kept on this computer (`store.js`) |
| `src/preload/preload.cjs` | The window's only door to the main process (`window.kit`: `boot`, `call`, `openExternal`, `meetingClosed`, `setScheme`, `setTitle`, `onFocus`) |
| `src/renderer/` | The screens (plain JavaScript modules, no build step) and the web kit's stylesheet (`kit.css`) |
| `src/shared/` | Used by both: the kit API client (`api.js`), kit resolution, theme tokens, use case features, the screen models (`screens.js`), the meeting options (`join.js`), the security rules |

- **Kit API calls run in the main process.** The window names a booking or an order; the main process adds its
  private token (`X-Booking-Token`, `X-Order-Token`) and, for host calls, the host code (`X-Host-Code`). Tokens and the
  host code never reach the page, and they are kept encrypted with the macOS keychain (Electron `safeStorage`) in
  `kit-store.json` in the app's data folder.
- **The window is locked down:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a
  Content-Security-Policy, no navigation away from the app, web links open in the browser (https only).
- **Camera and microphone** (and screen sharing) are granted with `session.setPermissionRequestHandler` only to the
  meeting's own origin, `https://<join.domain>`, and only while a meeting is open; macOS asks once for each.
- **The meeting:** `new MeetHourExternalAPI(join.domain, { roomName, jwt, pcode, apiKey, userInfo, configOverwrite,
  interfaceConfigOverwrite, parentNode })` from the script at `join.scriptUrl`; `configOverwrite.toolbarButtons` is
  `join.conference.toolbar` and `configOverwrite` carries the kit's Config Settings. Of the feature flags the web
  meeting acts on the pre-join page and invite; `disableDeepLinking` skips the "open in the desktop app" page.

## Known limits
- Stripe Checkout opens in the system browser and returns to the kit's web page (Stripe's return address must be on
  `KIT_PUBLIC_URL`), so you switch back to the app, which then asks for the booking or order again. Test payments
  need no browser.
- The meeting is the Meet Hour web conference inside the app window. Of the mobile feature flags it acts on the
  pre-join page and invite; recording, live streaming, tile view, shared video and the toolbox follow the toolbar.
- Observe silently opens the meeting with the token's read-only (ghost) buttons, microphone and camera off, and
  invite, recording and live streaming off; the observer is hidden only with Meet Hour's Ghost mode (live mode, a plan
  with Ghost mode). In demo mode the observer is visible and the meeting bar says so.
- Meeting settings (toolbar, colours, joining and video) are changed on the web host dashboard (`/host`), which the
  app opens in your browser.
- The macOS build is unsigned until you sign and notarise it (above).
