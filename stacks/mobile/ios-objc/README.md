# iOS (Objective-C) app

The kit's mobile app as a native iPhone and iPad app in Objective-C with UIKit (iOS 15.1 and up), with the Meet Hour iOS
SDK (`MeetHourSDK` from CocoaPods) for the meetings. It has the same screens as the React Native and Flutter apps and
talks only to the kit's web app (its kit API, `contract/kit-api.md`), never to Meet Hour directly.

## Install and run

You need a Mac with Xcode and CocoaPods (`sudo gem install cocoapods` or `brew install cocoapods`).

```bash
cd mobile
pod install                  # LANG=en_US.UTF-8 pod install if CocoaPods complains about the encoding
open MeetHourKit.xcworkspace # always the workspace, not the .xcodeproj
```

Start the kit's web app first (`cd web`, then the run commands in the kit's README). In Xcode pick an iPhone simulator and
press Run (⌘R).

- **Where the app finds the kit server:** `apiUrl` in `mobile/kit.config.json`, else `http://localhost:<apiPort>` (the iOS
  Simulator shares your Mac's network; the kit generator writes the web stack's port as `apiPort`). The app's Settings
  screen (gear icon on the home screen) can change it while the app runs, and checks it with `GET /api/kit/health`.
- **On a phone:** `localhost` is the phone itself. Put your Mac's address in Settings (`http://192.168.1.20:3000`) or set
  `apiUrl`, and pick your team under Signing & Capabilities. Plain `http` is allowed for local network addresses only;
  deploy the kit server with `https` for real use.
- **Theme and use case** come from the kit server (`GET /api/kit/config`, which follows `KIT_THEME` / `KIT_USE_CASE` in its
  `.env`). The bundled `kit.config.json` and `kit/catalog.json` are only used while the server cannot be reached.
- **The name under the icon** comes from `kit.config.json` (`appName`, the "My brand" name, else the theme's name), set
  by the "App name from kit.config.json" build phase. The app id is `io.meethour.starterkit`.

## What is where

| Folder | What |
|---|---|
| `MeetHourKit/App` | start (`main.m`, app and scene delegates), app state (`MHKAppState`: the kit, the server's answer, host sign-in) |
| `MeetHourKit/API` | the kit API client (`MHKClient`): every route, `X-Booking-Token` / `X-Order-Token` / `X-Host-Code`, errors as codes |
| `MeetHourKit/Kit` | catalog, theme and use case (`MHKKit`), theme tokens light and dark (`MHKTheme`), texts (`MHKFill`), payments, shop, observer, plans (`MHKFeatures`), what each screen shows (`MHKScreenModels`) |
| `MeetHourKit/Meeting` | join answer → SDK options (`MHKJoinOptions`), the meeting with `MeetHourView` under a slim bar (`MHKMeetingView`) |
| `MeetHourKit/Screens` | home, booking, waiting room, payment, shop, meeting, ended, host dashboard, host session, contacts / recordings / webhooks, settings |
| `MeetHourKit/Storage` | the keychain: host code, booking and order tokens, recent bookings and orders (`MHKStore`) |
| `MeetHourKit/UI` | building blocks in the theme's tokens, the base screen, the hero, problem cards |
| `MeetHourKitTests` | XCTest |

The screens:

- **Home:** the theme's photo, texts and features, the use case's steps and call to action, this device's bookings, the
  shop (live shopping, fundraising), and no "Video meetings by Meet Hour" line for white-label kits.
- **Booking** by flow: free times (one-to-one), a timetable with seats (classes, webinars), or straight into the queue
  (support). In demo mode it says nothing is scheduled ahead (`copy.demo.booked`).
- **Payment** (paid sessions, marketplace): test payments are paid at once; with Stripe, Checkout opens in Safari and the
  app asks for the booking again when you come back. Join answers `402` until paid.
- **Waiting room:** checks the booking every 4 seconds, checks the guest in, and opens the meeting by itself when the host
  admits them.
- **Meeting:** `POST /bookings/{id}/join`, then `MeetHourView` with the answer's `jwt`, `meetingId` (room), `passcode`,
  `https://<join.domain>` and `displayName`, the pre-join choice (`conference.config.prejoinPageEnabled`) and only the
  `conference.featureFlags` the SDK acts on (recording, live streaming, tile view, invite, video share, toolbox, pre-join,
  welcome page). The toolbar comes from the token itself; chat, raise-hand and captions flags are not sent, and
  `setInterfaceConfigOverride` is not called (no published SDK has it). Use cases that sell get a shop button in the bar.
- **Host:** sign in with the host code (`X-Host-Code`, demo mode: `demo`), waiting list with Admit, upcoming sessions with
  Start, "Scheduled on Meet Hour" in live mode, Observe silently (quality review; the bar says so when the observer is
  visible in demo mode), the Webinar plan badge, orders, new classes and webinars, contacts, recordings and webhooks.
- **Settings:** the kit server address.

People join as app users; the kit server decides who is host, guest or observer. The app never creates Meet Hour
contacts.

## Tests

```bash
cd mobile
xcodebuild test -workspace MeetHourKit.xcworkspace -scheme MeetHourKit -destination 'platform=iOS Simulator,name=<your simulator>'
```

- `MHKClientTests`: every kit API route (method, path, headers, body), no server, time-out, not JSON, 401, 402
  (payment and plan), 404, 409 (not admitted, too early, full), payments, orders and the observer.
- `MHKThemeTokensTests`: the same theme tokens as the React Native app for every palette, and readable text in light and
  dark for every theme.
- `MHKKitTests`: catalog, "My brand", the server's kit winning over the bundled one, texts, times, money, payments,
  orders, SDK options (observer included) and the keychain store.
- `MHKScreenMatrixTests`: one test per theme × use case (22 themes + My brand × 18 use cases): the screen models, and the
  home, booking, waiting, payment, host and meeting screens (observe where the use case has it) rendered in light and dark
  on an iPhone-sized view, every text filled in and nothing cut off.

The tests run inside the app (it is their host), so `kit/catalog.json` must be there: in the starter kits repository run
`node scripts/create-kit.mjs --in-place --stack ios-objc` first.

## Known limits

- iOS only (iPhone and iPad, iOS 15.1 or newer): pair the web kit with the Flutter or React Native app for Android.
- Stripe Checkout opens in Safari and returns to the kit's web page (Stripe's return address must be on `KIT_PUBLIC_URL`);
  switch back to the app, which then asks for the booking or order again. Test payments need no browser.
- The silent observer is hidden only with Meet Hour's Ghost mode (live mode, a plan with Ghost mode). In demo mode the
  observer is visible and the meeting bar says so.
- Meeting settings (toolbar, colours, joining and video) are changed on the kit's web host dashboard (`/host`).
- The iOS Simulator has no camera: the meeting shows your initials instead of video there.
