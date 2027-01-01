# Meet Hour starter kit: Android app (Kotlin)

A native Android app in Kotlin with Jetpack Compose (Material 3, Navigation Compose). It has the same screens, texts
and flows as the kit's web pages and its React Native app, talks to the kit's web backend (the kit API,
`contract/kit-api.md` in the starter kits repository) and opens meetings with the Meet Hour Android SDK.

## Run
Start the kit's web app first (it serves the kit API), then either open this folder in Android Studio and press Run,
or, with an emulator running (Android Studio's Device Manager, or `emulator -avd <name>`):

```bash
./gradlew installDebug
```

Needs JDK 17 or newer (Android Studio's own is fine) and the Android SDK: Android Studio writes `local.properties`
with `sdk.dir`; on the command line you can set `ANDROID_HOME` instead. minSdk 24 (Android 7.0), compile and target
SDK 36, application id `io.meethour.starterkit`.

### Which kit server the app uses
`kit.config.json` in this folder decides, and the build packs it into the app (build again after changing it):

- `apiUrl` set: that address (a phone: your computer's address on the local network, for example
  `http://192.168.1.20:3000`, or your deployed web app's `https://` address);
- else the computer running the emulator, `http://10.0.2.2:<apiPort>` (`apiPort` = the web stack's port, written by the
  kit generator; 3000 when missing).

Plain `http://` is allowed only to `10.0.2.2`, `localhost` and the `apiUrl` host when it is an `http://` address (the
build generates `res/xml/network_security_config.xml` from `kit.config.json`); everything else needs `https://`.

The theme, the use case and the app name on screen come from the kit server (`GET /api/kit/config`, which follows its
`.env`: `KIT_THEME`, `KIT_USE_CASE`, `KIT_BRAND_*`). The copy packed in the app (`kit.config.json` +
`kit/catalog.json`) is used only until the server answers. The launcher name (`appName`, else the theme's name) and
the icon colour (the theme's primary colour) are taken from `kit.config.json` when the app is built.

## Test
```bash
./gradlew test
```
JUnit tests on the JVM: the kit API client against a fake HTTP layer (headers, bodies, error codes, unreachable
server, payments, orders, observer), the API base address, the theme tokens (the same colours as the React Native
app for all 22 themes, light and dark, and readable contrast), the texts of all 18 use cases, and the join answer →
Meet Hour SDK options (feature flags, pre-join page). `ScreenMatrixTest` (Robolectric, Compose UI test) renders the
screens for every theme (22 + My brand) × every use case against an in-memory kit server and checks their texts (a few
minutes; the first run downloads Robolectric's Android runtime). The tests read `kit/catalog.json` like the app.

## Layout
| Path | What |
|---|---|
| `app/build.gradle.kts` | The build: packs `kit.config.json` and `kit/catalog.json` as assets, generates the app name, icon colour and network security config, pins the Meet Hour SDK |
| `app/src/main/java/io/meethour/starterkit/api/KitApi.kt` | The kit API client (every call of `contract/kit-api.md` 1.1) and its error codes |
| `.../api/HttpTransport.kt` | The HTTP layer (HttpURLConnection; tests swap in a fake) |
| `.../kit/` | The catalog and API models, theme / use case resolution, texts (`fill`), theme tokens, toolbar groups |
| `.../meeting/JoinOptions.kt` | Join answer → Meet Hour SDK options (room, token, passcode, name, feature flags, pre-join page) |
| `.../meeting/MeetingLauncher.kt` | Opens the meeting with the Meet Hour Android SDK and follows its events |
| `.../storage/SecureStore.kt` | Host code, booking and order tokens on the device, AES-GCM with a key in the Android Keystore |
| `.../ui/KitModel.kt` | App state: the kit (bundled, then from the server), the API client, the host sign-in |
| `.../ui/screens/` | Home, booking, waiting room (with the payment step), visit, ended, shop, host dashboard, host session (start or observe silently), meeting settings, webhooks, contacts, recordings, orders |
| `app/src/main/assets/feather.json` | Feather icons (the names the theme catalog uses) |
| `app/src/test/` | The unit tests; `resources/rn-theme-tokens.json` holds the React Native app's tokens to compare with |

## Meetings
`MeetingLauncher` opens the Meet Hour SDK's own full-screen meeting (`MeetHourActivity`) with the join answer of the
kit API: server `https://<domain>`, room = `meetingId`, token = `jwt`, the passcode, the display name, the answer's
`conference.featureFlags` and its pre-join choice. The meeting screen's title bar has an Up arrow back to the app (the
SDK's own screens after a failed join have no other way out), and the app closes the meeting screen when the SDK says
the meeting ended. The meeting's toolbar comes with the token (`ui_config.TOOLBAR_BUTTONS`
with `applyMeetingSettings`, set by the kit server); the app sends only the feature flags the SDK acts on (recording,
live streaming, tile view, invite, video sharing, toolbox, pre-join and welcome page), not `chat.enabled`,
`raise-hand.enabled` or `close-captions.enabled`. When the meeting closes (its hang-up button, the app's Leave
button or the back button), the app shows its ended screen.

The SDK (`go.meethour.io.react:meet-hour-sdk`) comes from https://repo.meethour.io/maven/releases/ and is pinned to
**5.0.25**: 5.0.27 stops with `NoSuchFieldError` (`cameraEnumerator`) when a meeting opens, because the
react-native-webrtc build it depends on lacks that field. Remove the `resolutionStrategy.force` in
`app/build.gradle.kts` once a newer SDK ships with a matching WebRTC build.

Release builds are signed with your computer's own Android debug key (`~/.android/debug.keystore`, which the
Android tools create), so they install for testing. Sign with your own upload key before publishing on Google Play.

## Payments, shop and observer (kit API 1.1)
- Paid bookings (paid sessions, marketplace): the waiting room shows the price and a Pay button. With Stripe on the kit
  server, the Checkout page opens in the system browser and the booking is checked again when you come back; with test
  payments it is marked paid at once ("Test payment: no money is taken"). Joining waits until it is paid.
- Products (live shopping, fundraising): the shop screen lists the products; orders are paid the same way. The host
  dashboard lists the latest orders.
- Quality review: "Observe silently" on the host dashboard joins with the observer token (in demo mode the observer is
  visible to others, and the screen says so).
- The host dashboard shows the Meet Hour plan the use case needs in live mode.
