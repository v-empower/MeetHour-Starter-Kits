# Meet Hour starter kit: mobile app in Kotlin Multiplatform

One app for Android and iOS in Kotlin Multiplatform with Compose Multiplatform. It has the same screens, texts and flows
as the kit's web pages and its React Native app, talks to the kit's web backend (the kit API,
`contract/kit-api.md` in the starter kits repository) and opens meetings with the Meet Hour mobile SDKs: the Meet Hour
Android SDK on Android and the Meet Hour iOS SDK (`MeetHourSDK`, used from Kotlin) on iOS.

| Folder | What |
|---|---|
| `shared/` | The app: kit API client, models, theme, screen logic and every screen (Compose Multiplatform), for both platforms |
| `androidApp/` | The Android app: one activity showing the shared screens, the meeting screen of the Meet Hour Android SDK |
| `iosApp/` | The Xcode project: a SwiftUI window showing the shared screens; the Meet Hour iOS SDK comes with CocoaPods |
| `kit.config.json`, `kit/catalog.json` | The kit (theme, use case, `apiUrl` / `apiPort`) and the 22 themes and use cases, written by the kit tool (`scripts/create-kit.mjs`) |

## Needs
- JDK 17 or newer (Android Studio's own is fine).
- The Android SDK with **SDK Platform 37.1** (Android Studio › SDK Manager): Compose 1.13 compiles against it. Android
  Studio writes `local.properties` with `sdk.dir`; on the command line you can set `ANDROID_HOME` instead. The iOS build
  needs it too, because it runs Gradle, which configures the Android and iOS parts together.
- For iOS: a Mac with Xcode and CocoaPods.

## Run
Start the kit's web app first (it serves the kit API).

### Android
With an emulator running (Android Studio's Device Manager, or `emulator -avd <name>`), or open this folder in Android
Studio and run `androidApp`:

```bash
./gradlew :androidApp:installDebug
```

minSdk 24 (Android 7.0), target SDK 36, application id `io.meethour.starterkit`.

### iOS
```bash
./gradlew :shared:generateDummyFramework    # once, before the first pod install
cd iosApp
pod install                                 # LANG=en_US.UTF-8 pod install if it complains about the encoding
open MeetHourKit.xcworkspace
```

In Xcode pick an iPhone simulator and press Run (⌘R). Always open the `.xcworkspace`. The Xcode build runs Gradle
(`:shared:syncFramework`) to build the shared Kotlin framework, so the first build takes a few minutes. The simulator
build is for Apple silicon Macs (`iosSimulatorArm64`); on a phone, pick your team under Signing & Capabilities.
iOS 15.1 and up, bundle id `io.meethour.starterkit`.

### Which kit server the app uses
`kit.config.json` in this folder decides, and both builds pack it into the app (build again after changing it):

- `apiUrl` set: that address (a phone: your computer's address on the local network, for example
  `http://192.168.1.20:3000`, or your deployed web app's `https://` address);
- else the computer running the emulator or simulator on the web stack's port (`apiPort`, written by the kit tool;
  3000 when missing): `http://10.0.2.2:<apiPort>` on the Android emulator, `http://localhost:<apiPort>` on the iOS
  Simulator.

The app's **Settings** screen (the gear on the home screen) changes the address on the device without a new build.
Plain `http://` is allowed only for local development: Android release builds allow it only to `10.0.2.2`,
`localhost` and the `apiUrl` host (debug builds to any host); iOS allows `localhost` and local network addresses.

The theme, the use case and the app name on screen come from the kit server (`GET /api/kit/config`, which follows its
`.env`: `KIT_THEME`, `KIT_USE_CASE`, `KIT_BRAND_*`). The copy packed in the app is used only until the server answers.
The name under the icon (`appName`, else the theme's name) is taken from `kit.config.json` when the app is built.

## Test
```bash
./gradlew :shared:testAndroidHostTest :androidApp:testDebugUnitTest
```

- `shared/src/commonTest` (kotlin.test, run on the JVM): the kit API client against a mocked HTTP engine (every
  endpoint, headers and bodies, error codes with 401 / 402 / 409, unreachable server and timeouts, payments, orders,
  the silent observer), the theme tokens (the same colours as the React Native app for all 22 themes, light and dark,
  and readable contrast), texts, money and the use case features, the join answer → SDK options, the app state, and
  `ScreenMatrixTest`: the screen models for **every theme (22 + My brand) × every use case (18)**, light and dark,
  demo and live (home, booking, waiting room with the payment step, host dashboard, meeting, shop, observer).
- `androidApp/src/test` (Robolectric, Compose UI tests): the real screens rendered for every use case and every theme in
  light and dark, and the flows: pay a booking (test payment) then join, buy in the shop, observe silently, admit and
  start, the plan badge, white-label without the Meet Hour credit.

The tests read `kit/catalog.json` like the app.

## Layout
| Path | What |
|---|---|
| `shared/src/commonMain/.../api/KitApi.kt` | The kit API client (every call of `contract/kit-api.md` 1.1, Ktor) and its error codes |
| `.../kit/` | Catalog and API models, theme / use case resolution, texts, theme tokens, use case features, screen models |
| `.../meeting/JoinOptions.kt` | Join answer → Meet Hour SDK options (room, token, passcode, server, name, feature flags, pre-join page) |
| `.../storage/KitStore.kt` | Host code, booking and order tokens, the server address on the device |
| `.../ui/` | App state (`KitModel`), theme, navigation, building blocks, the meeting stage; `ui/screens/` the screens |
| `shared/src/androidMain` | Android: Keystore-encrypted store, assets, browser, back button |
| `shared/src/iosMain` | iOS: Keychain store, bundle files, Safari, `IosMeetings` (MeetHourView from Kotlin), `MainViewController` |
| `androidApp/.../meeting/AndroidMeetings.kt` | Opens the meeting with the Meet Hour Android SDK and follows its events |
| `androidApp/build.gradle.kts` | Packs `kit.config.json` and `kit/catalog.json` as assets, app name, icon colour, network security config, SDK pin |
| `iosApp/MeetHourKit.xcodeproj` | Build phases copy the kit files into the app and set the app name from `kit.config.json` |

## Meetings
The kit API's join answer gives the SDK everything: server `https://<join.domain>`, room = `meetingId`, token = `jwt`,
the passcode, the display name, `conference.featureFlags` (only the flags the SDKs act on: recording, live streaming,
tile view, invite, video sharing, toolbox, pre-join and welcome page; never `chat.enabled`, `raise-hand.enabled` or
`close-captions.enabled`) and the pre-join choice. The toolbar comes with the token (`ui_config.TOOLBAR_BUTTONS` with
`applyMeetingSettings`, set by the kit server). People join as app users; the server decides roles.

- **Android**: the Meet Hour SDK (`go.meethour.io.react:meet-hour-sdk` from https://repo.meethour.io/maven/releases/)
  opens its own full-screen meeting (`MeetHourActivity`, with an Up arrow back to the app). Pinned to **5.0.25**:
  5.0.27 stops with `NoSuchFieldError` (`cameraEnumerator`) when a meeting opens. Remove the
  `resolutionStrategy.force` in `androidApp/build.gradle.kts` once a newer SDK ships with a matching WebRTC build.
- **iOS**: `MeetHourSDK` 5.0.31 from CocoaPods, used from Kotlin through the Kotlin CocoaPods plugin (`cocoapods { pod(...) }`
  in `shared/build.gradle.kts`): `IosMeetings` puts a `MeetHourView` in the kit's meeting stage under its bar (title,
  Shop, Leave) and follows it through `MeetHourViewDelegate`. `Info.plist` has `GADApplicationIdentifier` (Google's
  sample id: the SDK embeds Google Mobile Ads and stops without one) and `NSCalendarsUsageDescription`.

When the meeting closes (its hang-up button, Leave, or Android's back button), the app shows its ended screen.

## Payments, shop and observer (kit API 1.1)
- Paid bookings (paid sessions, marketplace): the waiting room shows the price and a Pay button. With Stripe on the kit
  server, the Checkout page opens in the system browser and the booking is checked again when you come back; with test
  payments it is marked paid at once ("Test payment: no money is taken"). Joining waits until it is paid.
- Live shopping and fundraising: the shop on the home screen and next to the meeting (Shop / Give in the meeting bar);
  orders are kept on the device with their private token; the host dashboard lists the latest orders.
- Quality review: **Observe silently** on the host dashboard joins with the read-only ghost toolbar, microphone and
  camera off. In demo mode the observer is visible and the meeting bar says so.
- White-label: no "Video meetings by Meet Hour" line; the meeting's branding is set by the kit server.
- Webinar plan use cases show the plan badge on the host dashboard.

## Known limits
- Android: Meet Hour Android SDK pinned to 5.0.25 (5.0.27 crashes when the meeting opens).
- iOS: the Kotlin CocoaPods plugin is in maintenance mode in Kotlin 2.4 and warns that Xcode 27 is newer than it was
  tested with; the build works. MeetHourSDK is published on CocoaPods only.
- The iOS build also needs the Android SDK (Gradle configures both parts).
- Stripe Checkout returns to the kit's web page; switch back to the app, which asks for the booking or order again.
- Meeting settings (toolbar, colours, joining, video) are on the kit's web host dashboard (the app opens `/host` in the
  browser).
