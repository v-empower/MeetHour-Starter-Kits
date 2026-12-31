# Meet Hour starter kit: mobile app (Flutter)

The kit's mobile app: the same screens as the web app (home, booking, waiting room, the video call, the payment step,
the shop and the host dashboard with Meeting settings, orders and Observe silently), talking to the kit's web backend
over the kit API (contract 1.1), and joining meetings with the official
[Meet Hour Flutter SDK](https://pub.dev/packages/meet_hour).

## Run it

Start the kit's web app first (`docker compose up` in the kit folder, or `npm run dev` / `php artisan serve` in `web/`),
then:

```bash
flutter pub get
flutter run            # pick the iOS Simulator or the Android emulator
```

Requirements: Flutter 3.50 or newer, Xcode with CocoaPods (iOS 15.1 or newer), Android SDK with JDK 17+ (Android 7.0 /
API 24 or newer).

### Where the app finds the kit server
1. `flutter run --dart-define=KIT_API_URL=http://192.168.1.20:3000`, if given;
2. `apiUrl` in `kit.config.json`;
3. otherwise your computer as the simulator sees it: `http://localhost:3000` on the iOS Simulator,
   `http://10.0.2.2:3000` on the Android emulator (port 8000 for a Laravel kit).

On a phone, use your computer's address on the same Wi-Fi, or your deployed web app (https). Debug Android builds allow
plain http to `10.0.2.2` and `localhost` only (`android/app/src/debug/res/xml/network_security_config.xml`: add your
computer's address there to test over Wi-Fi). If nothing answers, the app shows the address it tried.

## What is where
| Path | What |
|---|---|
| `kit/catalog.json`, `kit.config.json` | The theme and use case (written by the kit generator, bundled as assets) |
| `lib/kit/` | Catalog models, the resolved kit (theme, use case, app name), text filling |
| `lib/theme.dart` | Light and dark colours from the theme palette (the same maths as the web app's `lib/theme.ts`) |
| `lib/api/` | Kit API client (`X-Booking-Token` for guests, `X-Order-Token` for orders, `X-Host-Code` for the host) and its objects |
| `lib/meeting/` | Join answer → Meet Hour SDK options and feature flags; opening the meeting |
| `lib/payments/` | Opens Stripe Checkout in the system browser (`url_launcher`) |
| `lib/screens/` | Home, Book, Waiting (with the payment step), Visit, Shop, Host (dashboard, orders, Meeting settings, the host's meeting, Observe silently) |
| `lib/storage/` | Booking and order tokens and the host code, in the Keychain / Android encrypted storage |

The app name on the phone comes from the kit too: `android/app/build.gradle.kts` and the "Kit app name" build phase
(`ios/scripts/kit_app_name.sh`) read `kit.config.json` and `kit/catalog.json`.

## Use case features (kit API 1.1)
The app follows the use case the server answers (`GET /api/kit/config`):
- **Paid bookings** (paid sessions, marketplace): after booking, an unpaid booking shows the payment step (amount and
  "Pay {amount}") instead of Join. With test payments (no `STRIPE_SECRET_KEY` on the server) the booking is paid at once
  and the page says no money is taken. With Stripe, Checkout opens in the system browser; back in the app, the booking
  is read again. Joining an unpaid booking (`402 payment_required`) goes back to the payment step.
- **Shop** (live shopping, fundraising): a shop on Home and on the call screen lists `GET /api/kit/products`; buying
  asks for name, e-mail (from the booking on this phone) and quantity, then `POST /api/kit/orders`. Each order's token
  stays on the phone and the order is read again (`GET /api/kit/orders/{id}`) when the app comes back.
- **Host**: an Orders tab when the use case sells, "Observe silently" on sessions for quality review (a join with role
  `observer`; chat, raise hand and invite are off; in demo mode the observer is visible to others and the app says so),
  and a badge with the Meet Hour plan webinar-plan use cases need in live mode (`402 plan_required` is explained).
- **White-label**: no Meet Hour credit line in the app.

## Demo mode
With no Meet Hour keys in the web app's `.env`, the kit runs in demo mode: sample data, and joining uses a 10-minute test
meeting from the Meet Hour portal. When the portal cannot give one, the app explains it ("Demo meetings are not
available right now"); booking, the waiting room and the host dashboard still work.

## Meet Hour SDK setup (already done here)
- iOS: `platform :ios, '15.1'`, static frameworks and `ENABLE_BITCODE = NO` in `ios/Podfile`; camera, microphone and
  calendar texts and `GADApplicationIdentifier` in `ios/Runner/Info.plist` (the SDK crashes without
  `GADApplicationIdentifier` and `NSCalendarsUsageDescription`).
- The meeting's toolbar comes from the join token (`ui_config.TOOLBAR_BUTTONS` with `applyMeetingSettings`, which the
  kit server sends); the app passes only the feature flags the SDK acts on (no chat, raise-hand or close-captions
  flags, and no interface config overrides, which no published SDK has).
- Android: `minSdk 24`, `tools:replace="android:label,android:allowBackup"` in the manifest, and the SDK's keep rules
  in `android/app/proguard-rules.pro` for release builds.

## Tests
```bash
flutter analyze
flutter test
```

## Known limit until the next SDK release: Meet Hour Android SDK pinned to 5.0.25
`meet_hour` asks for the Meet Hour Android SDK 5.0.27, which sets `WebRTCModuleOptions.cameraEnumerator` /
`screenCaptureListener`, fields its own `react-native-webrtc` build (124.0.7-meethour-24344445, the only one published)
does not have: the meeting screen would close at once with `NoSuchFieldError`. `android/build.gradle.kts` therefore
forces `go.meethour.io.react:meet-hour-sdk:5.0.25` (`resolutionStrategy.force`), which is built for the same React
Native and WebRTC and does not use those fields. Remove that block once Meet Hour publishes an Android SDK with a
matching WebRTC build (the next SDK release). iOS is not affected.
