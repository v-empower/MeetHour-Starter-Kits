# Meet Hour starter kit: Android app (Java)

A native Android app in Java with the same screens as the kit's web pages: home (the theme's banner and texts), booking
(free times, a timetable with seats, or a queue), the waiting room, the payment step for paid bookings, the shop for use
cases that sell, the meeting with the Meet Hour Android SDK, the host dashboard and a settings screen for the kit
server's address. It talks only to the kit's web app (the kit API, `contract/kit-api.md` 1.1); the web app talks to
Meet Hour.

Plain Android views built in code (no extra UI library), `HttpURLConnection` and `org.json` for the kit API, and the
Meet Hour Android SDK (`go.meethour.io.react:meet-hour-sdk` from `https://repo.meethour.io/maven/releases/`).

## Install
- JDK 17 or newer (Android Studio's own JDK is fine).
- The Android SDK: Android Studio writes `local.properties` when you open this folder; otherwise set `ANDROID_HOME`.
- `kit.config.json` and `kit/catalog.json` in this folder (a kit made by the Meet Hour Studio or
  `scripts/create-kit.mjs` has them; in the starter kits repository run
  `node scripts/create-kit.mjs --in-place --stack android-java`). The build packs both into the app.

## Run
Start the kit's web app first (it serves the kit API), then:

```bash
cd mobile
./gradlew installDebug      # with an emulator running; or open mobile/ in Android Studio and press Run
```

- **Emulator:** the app finds the web app at `http://10.0.2.2:<apiPort>` (`apiPort` in `kit.config.json`, written by
  `scripts/create-kit.mjs`: Next.js 3000, Laravel 8000 ...). Start an emulator from Android Studio's Device Manager or with
  `emulator -avd <name>`.
- **Phone:** set the kit server's address in the app's **Settings** (home screen footer), or `apiUrl` in
  `kit.config.json` and build again, to your computer's address and the web app's port, for example
  `http://192.168.1.20:3000`. Debug builds may use plain `http://` to any address; release builds only to the emulator
  host, `localhost` and the `apiUrl` in `kit.config.json` (`app/build.gradle` writes the network security config).
- **The name on the phone** comes from `kit.config.json` (`appName`, else the "My brand" name, else the theme's name)
  and the icon colour from the theme, when the app is built. The screens follow the kit server's theme and use case
  (`GET /api/kit/config`); the copy packed in the app shows only while the server cannot be reached.
- App id `io.meethour.starterkit`. Sign release builds with your own key (Android Studio's Build menu: a signed App Bundle
  or APK).

## What is where
| Path | What |
|---|---|
| `app/src/main/java/io/meethour/starterkit/api/KitApi.java` | The kit API client: every endpoint, `X-Booking-Token` / `X-Order-Token` / `X-Host-Code`, errors as `KitApiError` |
| `.../kit/` | Catalog, theme and use case (`Kit`), theme tokens for light and dark (`Tokens`, the web kit's maths), use case features (`Features`: payments, shop, observer, white-label, plans), what each screen shows (`Screens`), join answer → SDK options (`Conference`) |
| `.../ui/` | The screens (one activity each) and the building blocks in the theme's colours (`Ui`) |
| `.../meeting/` | The meeting: the SDK's `MeetHourActivity` with the kit's bar (title, notice, Shop, Leave) |
| `KitApp.java`, `Store.java` | App state (the kit server's answer), what stays on the device (booking and order tokens, host code, server address) |

## How a visit works
1. Booking (`POST /api/kit/bookings`) gives a private guest token, kept on the device (never backed up).
2. Paid bookings: the payment step (`POST /bookings/{id}/pay`): test payments are paid at once; with Stripe, Checkout
   opens in the system browser and the app asks for the booking again when you come back.
3. The waiting room polls the booking; use cases with admit open the meeting when the host lets the guest in.
4. Joining (`POST /bookings/{id}/join`) gives the `join` answer; the SDK gets `jwt`, `meetingId` as the room, the
   passcode, `https://<join.domain>`, the display name, `prejoinPageEnabled` and only the feature flags the SDK acts on
   from `join.conference.featureFlags` (never chat / raise-hand / captions flags, no `setInterfaceConfigOverride`). The
   meeting's toolbar comes from the token itself.
5. Host: sign in with the host code (`X-Host-Code`), admit, start (moderator), Observe silently (quality review), add
   classes and webinars, see orders, contacts and recordings. In live mode, sessions whose meeting exists say
   "Scheduled on Meet Hour"; webinar-plan use cases show the plan badge.

## Tests
```bash
cd mobile && ./gradlew test
```
- `ScreenMatrixTest`: every theme (22 + My brand) × every use case (18): light and dark tokens readable, and what home,
  booking, the waiting room, the payment step, the shop, the meeting options, the host dashboard and the silent observer
  show (414 tests).
- `ScreensTest` (Robolectric): the real screens for every use case, light and dark, against an in-memory kit server:
  booking by flow, paying, the waiting room, opening the meeting, the host dashboard, buying in the shop.
- `ThemeScreensTest` (Robolectric): every theme on the home and booking screens, light and dark.
- `ApiClientTest`, `HttpTransportTest`: every kit API endpoint, headers and bodies, 401 / 402 / 404 / 409 / 503, no
  network, time-outs, answers that are not JSON.
- `KitTest`, `FeaturesTest`: theme and use case resolution (my-brand included), the tokens colour for colour against
  the React Native app's, text filling, times, money, payments, orders, plans, the SDK options.

## Known limits
- Android only; there is no iOS app in this stack (pair the kit with an iOS stack for iPhone).
- The Meet Hour Android SDK is pinned to 5.0.25 (`app/build.gradle`): the published 5.0.27 crashes when the meeting
  opens (`NoSuchFieldError` for `cameraEnumerator`: its WebRTC build lacks the field). The pin moves up with the next SDK
  release.
- The meeting opens in the Meet Hour SDK's own full-screen screen (`MeetHourActivity`) under the kit's bar; the app
  shows its ended screen when the meeting closes.
- Stripe Checkout opens in the system browser and returns to the kit's web page (Stripe's return address must be on
  `KIT_PUBLIC_URL`), so you switch back to the app, which then asks for the booking or order again. Test payments need
  no browser.
- Observe silently opens the meeting with the token's read-only (ghost) buttons, microphone and camera off, and invite,
  recording and live streaming off; the observer is hidden only with Meet Hour's Ghost mode (live mode, a plan with
  Ghost mode). In demo mode the observer is visible and the meeting bar says so.
- Meeting settings (toolbar, colours, joining, video) and the webhook log are on the web host dashboard (`/host`).
