# Meet Hour starter kit: mobile app (Flutter)

The kit's mobile app: the same screens as the web app (home, booking, waiting room, the video call and the host
dashboard with Meeting settings), talking to the kit's web backend over the kit API, and joining meetings with the
official [Meet Hour Flutter SDK](https://pub.dev/packages/meet_hour).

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
| `lib/api/` | Kit API client (`X-Booking-Token` for guests, `X-Host-Code` for the host) and its objects |
| `lib/meeting/` | Join answer → Meet Hour SDK options and feature flags; opening the meeting |
| `lib/screens/` | Home, Book, Waiting, Visit, Host (dashboard, Meeting settings, the host's meeting) |
| `lib/storage/` | Booking tokens and the host code, in the Keychain / Android encrypted storage |

The app name on the phone comes from the kit too: `android/app/build.gradle.kts` and the "Kit app name" build phase
(`ios/scripts/kit_app_name.sh`) read `kit.config.json` and `kit/catalog.json`.

## Demo mode
With no Meet Hour keys in the web app's `.env`, the kit runs in demo mode: sample data, and joining uses a 10-minute test
meeting from the Meet Hour portal. When the portal cannot give one, the app explains it ("Demo meetings are not
available right now"); booking, the waiting room and the host dashboard still work.

## Meet Hour SDK setup (already done here)
- iOS: `platform :ios, '15.1'`, static frameworks and `ENABLE_BITCODE = NO` in `ios/Podfile`; camera and microphone
  texts in `ios/Runner/Info.plist`.
- Android: `minSdk 24`, `tools:replace="android:label,android:allowBackup"` in the manifest, and the SDK's keep rules
  in `android/app/proguard-rules.pro` for release builds.

## Tests
```bash
flutter analyze
flutter test
```

## Known issue: Meet Hour Android SDK pinned to 5.0.25
`meet_hour` asks for the Meet Hour Android SDK 5.0.27, which sets `WebRTCModuleOptions.cameraEnumerator` /
`screenCaptureListener`, fields its own `react-native-webrtc` build (124.0.7-meethour-24344445, the only one published)
does not have: the meeting screen would close at once with `NoSuchFieldError`. `android/build.gradle.kts` therefore
forces `go.meethour.io.react:meet-hour-sdk:5.0.25` (`resolutionStrategy.force`), which is built for the same React
Native and WebRTC and does not use those fields. Remove that block once Meet Hour publishes an Android SDK with a
matching WebRTC build. iOS is not affected.
