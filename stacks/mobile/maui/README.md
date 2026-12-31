# .NET MAUI app (iOS and Android)

The kit's mobile app in C# with .NET MAUI (.NET 10), one project for iPhone/iPad and Android phones. It has the same
screens as the React Native and Flutter apps and talks only to the kit's web app (its kit API, `contract/kit-api.md`),
never to Meet Hour directly. The view models follow MVVM; everything the screens decide lives in a plain .NET library
with xUnit tests.

## Install and run

You need the .NET 10 SDK with the MAUI workload, and for iOS a Mac with Xcode; for Android, the Android SDK and JDK 17 or
newer (Android Studio brings both).

```bash
cd mobile
dotnet workload install maui          # once (sudo on macOS)
dotnet build MeetHourKit/MeetHourKit.csproj -t:Run -f net10.0-ios       # boots an iOS Simulator and starts the app
dotnet build MeetHourKit/MeetHourKit.csproj -t:Run -f net10.0-android   # with an Android emulator running (or a phone over USB)
```

Start the kit's web app first (`cd web`, then the run commands in the kit's README). You can also open
`MeetHourKit/MeetHourKit.csproj` in Visual Studio Code (C# Dev Kit + .NET MAUI extension), Rider or Visual Studio and
press Run.

- **Xcode:** .NET for iOS checks for the exact Xcode it was built with; the project sets `ValidateXcodeVersion` to `false`
  so it also builds with a newer Xcode. Keep the MAUI workload current (`dotnet workload update`) so its iOS SDK matches
  your Xcode.
- **A slow emulator:** a Debug build starts the .NET runtime without ahead-of-time compilation and can take long enough
  for Android to stop it on a busy machine; `-c Release` starts quickly. A fresh emulator shows Chrome's welcome screen
  the first time a meeting opens.

- **Where the app finds the kit server:** `apiUrl` in `mobile/kit.config.json`, else `http://localhost:<apiPort>` on the
  iOS Simulator (it shares your Mac's network) and `http://10.0.2.2:<apiPort>` on the Android emulator (the kit generator
  writes the web stack's port as `apiPort`). The app's Settings screen (gear icon on the home screen) changes it while
  the app runs and checks it with `GET /api/kit/health`.
- **On a phone:** `localhost` is the phone itself. Put your computer's address in Settings (`http://192.168.1.20:3000`)
  or set `apiUrl`. Plain `http` is allowed for local addresses only (iOS App Transport Security, Android
  `usesCleartextTraffic` for development); deploy the kit server with `https` for real use. For an iPhone, set your Apple
  team for signing (`-p:CodesignKey=...` or in your IDE).
- **Theme and use case** come from the kit server (`GET /api/kit/config`, which follows `KIT_THEME` / `KIT_USE_CASE` in its
  `.env`). `kit.config.json` and `kit/catalog.json` are packed into the app (embedded resources) and only used while the
  server cannot be reached.
- **The name under the icon and the icon colour** come from `kit.config.json` when the app is built (`appName`, the
  "My brand" name, else the theme's name; the theme's primary colour). The app id is `io.meethour.starterkit`.

## The meeting

There are no .NET bindings of the Meet Hour mobile SDKs yet. The app asks the kit API for the join answer and opens its
`joinUrl` (`https://<join.domain>/<meetingId>?pcode=<passcode>&mt=<jwt>`, that person's own link) in the browser inside
the app (`Browser.OpenAsync` with `BrowserLaunchMode.SystemPreferred`: SFSafariViewController on iOS, Custom Tabs on
Android), where the Meet Hour web conference runs: the pre-join page first (when the kit's Config Settings have it), the
toolbar from the token (`ui_config.TOOLBAR_BUTTONS`). The page behind the browser keeps the title, **Open the meeting
again**, **Leave** and, for live shopping and fundraising, the shop.

`MeetHourKit.Core/Meeting/JoinOptions.cs` already builds what a native SDK binding takes from the same answer: the room,
`https://<join.domain>`, the token, the passcode, the display name, the pre-join choice
(`conference.config.prejoinPageEnabled`) and only the `conference.featureFlags` the SDK acts on (recording, live
streaming, tile view, invite, video share, toolbox, pre-join, welcome page). Chat, raise-hand and captions flags are never
passed, and nothing calls `setInterfaceConfigOverride` (no published SDK has it). Binding the Meet Hour iOS SDK
(`MeetHourSDK`) and Android SDK (`go.meethour.io.react:meet-hour-sdk`) for .NET is the next step; the view models would
hand these options to it instead of opening the browser.

## What is where

| Folder | What |
|---|---|
| `MeetHourKit.Core/Api` | the kit API client (`KitApiClient`, HttpClient): every route, `X-Booking-Token` / `X-Order-Token` / `X-Host-Code`, errors as codes (`KitApiException`) |
| `MeetHourKit.Core/Kit` | catalog, theme and use case (`KitResolver`), theme tokens light and dark (`ThemeTokens`), texts and times (`Fill`), payments, shop, observer, plans (`Features`), the icon font map |
| `MeetHourKit.Core/Meeting` | join answer → SDK options and the meeting link (`JoinOptions`) |
| `MeetHourKit.Core/Screens` | what each screen shows for a theme × use case (`ScreenModels`) |
| `MeetHourKit.Core/Storage` | host code, booking and order tokens, recent bookings and orders (`KitStore`, on SecureStorage in the app) |
| `MeetHourKit/Services` | app state (`KitState`: the kit, the server's answer, host sign-in), theme tokens into the resources, navigation, browsers, polling |
| `MeetHourKit/ViewModels` | one view model per page |
| `MeetHourKit/Views` | the pages (XAML, compiled bindings), the shop and the meeting card |
| `MeetHourKit/Resources` | styles (all from the theme tokens), Feather icon font (MIT), app icon and splash |
| `MeetHourKit.Tests` | xUnit |

The screens:

- **Home:** the theme's photo, texts and features, the use case's steps and call to action, this device's bookings, the
  shop (live shopping, fundraising), and no "Video meetings by Meet Hour" line for white-label kits.
- **Booking** by flow: free times (one-to-one), a timetable with seats (classes, webinars), or straight into the queue
  (support). In demo mode it says nothing is scheduled ahead (`copy.demo.booked`).
- **Payment** (paid sessions, marketplace): test payments are paid at once and say "Test payment: no money is taken";
  with Stripe, Checkout opens in the system browser and the app asks for the booking again when it is back in front.
  Join answers `402` until paid.
- **Waiting room:** checks the booking every 4 seconds, checks the guest in, and opens the meeting by itself when the host
  admits them.
- **Meeting:** `POST /bookings/{id}/join`, then the meeting link in the in-app browser (see above).
- **Host:** sign in with the host code (`X-Host-Code`, demo mode: `demo`), waiting list with Admit, upcoming sessions with
  Start, "Scheduled on Meet Hour" in live mode, Observe silently (quality review; the page says so when the observer is
  visible in demo mode), the Webinar plan badge, orders, new classes and webinars, contacts, recordings and a test webhook.
- **Settings:** the kit server address.

People join as app users; the kit server decides who is host, guest or observer. The app never creates Meet Hour
contacts. Light and dark follow the phone's setting.

## Tests

```bash
cd mobile
dotnet test MeetHourKit.Tests
```

Plain .NET, no device needed. They read the kit's `kit/catalog.json` (in the starter kits repository run
`node scripts/create-kit.mjs --in-place --stack maui` first).

- `ApiClientTests`: every kit API route (method, path, headers, body), no server, time-out, not JSON, 401, 402 (payment
  and plan), 404, 409 (not admitted, too early, full), payments, orders and the observer.
- `ThemeTokensTests`: the same colour maths as the web kit and the React Native app, and readable text in light and dark
  for every theme.
- `FeaturesTests`, `JoinOptionsTests`, `KitTests`: payments, the shop, plans, copy fallbacks, money, SDK options and the
  meeting link (observer included), the catalog, "My brand", the server's kit winning over the bundled one, texts, times,
  icons and the token store.
- `ScreenMatrixTests`: one test per theme × use case (22 themes + My brand × 18 use cases): theme tokens in light and
  dark, and the home, booking, waiting, payment, shop, meeting, host and observer screen models, every text filled in.

## Known limits

- No .NET binding of the Meet Hour mobile SDKs yet: the meeting is the Meet Hour web conference in the in-app browser, so
  the SDK's feature flags do not apply there (the token's toolbar and the kit's Config Settings decide the meeting, as on
  the web page). A binding is the next step.
- The app cannot see when someone hangs up inside the browser: closing the browser comes back to the meeting page, where
  **Leave** ends the visit.
- Stripe Checkout opens in the system browser and returns to the kit's web page (Stripe's return address must be on
  `KIT_PUBLIC_URL`); switch back to the app, which then asks for the booking or order again. Test payments need no
  browser.
- The silent observer gets the token's read-only (ghost) buttons, and its link asks the conference to start with
  microphone and camera off; it is hidden only with Meet Hour's Ghost mode (live mode, a plan with Ghost mode). In demo
  mode the observer is visible and the page says so.
- Meeting settings (toolbar, colours, joining and video) are changed on the kit's web host dashboard (`/host`).
