# Meet Hour starter kit: Ionic + Capacitor app

The kit's mobile app as an **Ionic 8** app in **React**, wrapped for iOS and Android with **Capacitor 7**. It has the same
screens as the kit's web pages and the other mobile apps (home, booking, waiting room, payment step, shop, meeting, host
dashboard, settings) and talks to the kit's web app through the kit API ([`contract/kit-api.md`](../../../contract/kit-api.md)).

Why React: the kit's reference mobile app is React Native, so the app's logic (the API client, the theme tokens, the
screen models in `src/lib/`) is the same TypeScript, and the screens are React components a React developer already
knows. Ionic's components (pages, header, buttons, fields, the router with page transitions and the Android back button)
give it a native feel on both platforms.

## How joining works (and what it does not do)

There is **no Meet Hour Capacitor plugin**, so this app does not embed a native Meet Hour SDK. To join, it asks the kit
server for the person's join answer and opens its `joinUrl` (`https://meethour.io/<meetingId>?pcode=…&mt=<jwt>`, that
person's own link) in **Capacitor's in-app browser** (`@capacitor/browser`: SFSafariViewController on iOS, Chrome Custom
Tabs on Android). The Meet Hour web conference runs there: the pre-join page, the camera and microphone prompts (from
the browser) and the meeting itself.

- The role, the toolbar and the look come from the token (the kit's Conference UI Settings, `ui_config`), as on the web.
  The SDK feature flags of the join answer (`join.conference.featureFlags`) are for native SDKs and do not apply.
- No native SDK features: no picture-in-picture, CallKit, or meeting events in the app. When the person closes the
  in-app browser, the meeting screen offers **Rejoin** (a fresh token) and **Leave**; the app cannot tell whether they
  hung up or only closed the browser.
- The link carries `#config.disableDeepLinking=true`, so the conference skips its "use the Meet Hour app" page for phones
  and the in-app browser goes straight to the pre-join page. The silent observer's link also asks the conference to
  start with microphone and camera off (`config.startWithAudioMuted=true&config.startWithVideoMuted=true`); its buttons
  are the token's read-only ghost toolbar. In demo mode the observer is visible, and the observe screen says so before
  the meeting opens. A link's `#fragment` stays on the device (it is not sent to any server).
- Live shopping and fundraising keep the shop on the meeting screen: close the browser to shop, then rejoin.

A Capacitor plugin wrapping the Meet Hour iOS and Android SDKs is the next step; the join answer already carries
everything such a plugin needs (`jwt`, `meetingId`, `passcode`, `domain`, `displayName`, `conference.featureFlags`).

## Install and run

You need Node.js 20.19 or newer. iOS: Xcode and CocoaPods. Android: Android Studio (it brings JDK 21, which Capacitor 7
needs) and an emulator from its Device Manager.

Start the kit's web app first (it serves the kit API), then:

```bash
cd mobile
npm install                 # also writes the app name from kit.config.json into the iOS and Android projects
npm run build               # the web app into dist/
npx cap sync                # copies dist/ into ios/ and android/, installs the native plugins (pod install)
npx cap run ios             # pick a simulator; or: npx cap run android (with an emulator running)
```

`npx cap open ios` / `npx cap open android` opens the native project in Xcode / Android Studio instead (press Run there).
After changing code or `kit.config.json`, run `npm run build && npx cap sync` again. `npm run dev` shows the screens in a
desktop browser for quick work on the layout (the Vite dev server forwards `/api` to the kit's web app; meetings open in
a new tab).

### Where the app finds the kit server

- `apiUrl` in `mobile/kit.config.json`, when set;
- else the computer running the simulator / emulator on the web app's port (`apiPort`, written by the kit generator):
  `http://localhost:<port>` on the iOS Simulator, `http://10.0.2.2:<port>` on the Android emulator;
- on a phone, set your computer's address in the app's **Settings** (gear icon on the home screen), for example
  `http://192.168.1.20:3000`, or put it in `apiUrl` and build again. Settings also checks the connection
  (`GET /api/kit/health`) and switches light / dark.

The API calls go through Capacitor's native HTTP (`CapacitorHttp`), so the kit's web app needs no CORS headers. While you
develop, the kit server runs on plain http: the iOS app allows local networking (`NSAllowsLocalNetworking`) and the
Android app allows cleartext traffic (`android:usesCleartextTraffic`). Serve the kit over https and remove both for
production.

### Theme and texts

The theme, the use case and the app's name come from the kit server (`GET /api/kit/config`), which reads `KIT_THEME`,
`KIT_USE_CASE` and the `KIT_BRAND_*` values from its `.env`. The copy bundled in the app (`kit.config.json` +
`kit/catalog.json`) is only used while the server cannot be reached. Light and dark follow the phone (or the choice in
Settings). The name on the phone comes from `kit.config.json` (`npm run set-app-name`).

## Tests

```bash
cd mobile
npm test                    # Vitest
```

- `tests/api.test.ts`: every kit API endpoint (method, path, headers, body), the error codes the screens act on
  (401 `host_auth`, 402 `payment_required` / `plan_required`, 409 `not_admitted` / `too_early` / `full`), pay, orders and
  observe, unreachable / slow / non-JSON servers, and the native HTTP adapter.
- `tests/matrix.test.tsx`: **every theme × every use case** (22 themes + My brand × 18 use cases): the theme tokens in
  light and dark, the screen models, and the screens rendered with Ionic React (Testing Library) in light and dark under
  the theme's CSS variables: home, booking, waiting room, payment step, shop, meeting, host dashboard, silent observer.
- `tests/join.test.ts`, `features.test.ts`, `fill.test.ts`, `theme.test.ts`: the meeting link, payments and orders,
  texts and dates, theme maths.

## Files

| Path | What |
|---|---|
| `src/lib/api.ts` | The kit API client (`X-Booking-Token`, `X-Order-Token`, `X-Host-Code`, error codes) |
| `src/lib/http.ts` | Native HTTP for the client on phones (CapacitorHttp) |
| `src/lib/photo.ts` | The theme photo through native HTTP on phones (the Android web view does not load plain-http images into the app's page) |
| `src/lib/join.ts` | The meeting link from the join answer |
| `src/lib/native.ts` | In-app browser (meetings), system browser (Stripe Checkout), app state, status bar |
| `src/lib/screens.ts`, `features.ts` | What each screen shows for a theme × use case (the tests go through all of them) |
| `src/lib/theme.ts` | Theme tokens (light / dark) and the CSS variables Ionic and `src/theme/kit.css` use |
| `src/lib/storage.ts` | Host code, booking and order tokens, settings (Capacitor Preferences) |
| `src/pages/` | The screens; `src/components/` the shop, the meeting screen and shared pieces |
| `ios/`, `android/` | The Capacitor native projects (app id `io.meethour.starterkit`) |

## Known limits

- No native Meet Hour SDK (no Meet Hour Capacitor plugin yet): meetings run on the Meet Hour web conference in the in-app
  browser; see "How joining works".
- Payments: test payments are paid at once in the app. With Stripe, Checkout opens in the system browser and returns to
  the kit's web page (Stripe's return address must be on `KIT_PUBLIC_URL`); switch back to the app, which asks for the
  booking or order again when it comes to the front (or tap Refresh).
- Tokens (booking, order, host code) are kept in Capacitor Preferences: private to the app, but not in the keychain /
  keystore. Add a secure storage plugin for production.
- Meeting settings (toolbar, colours, joining, video) are on the kit's web host dashboard (`/host`); the app's host
  screen has the waiting list, Admit, Start, Observe silently, orders, new classes and webinars, contacts, recordings and
  webhooks.
- iOS 15 or newer (current Xcode builds for iOS 15 and up); Android 6 (API 23) or newer.
