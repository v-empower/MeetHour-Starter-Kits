# Meet Hour starter kit: iOS app (Swift)

A native iOS app in Swift and SwiftUI with the same screens, texts, flows and theme colours (light and dark) as the
React Native and Flutter apps of the kit. It talks to the kit's web app (any web stack: they all serve the same kit API,
`contract/kit-api.md` in the starter kits repository) and opens meetings with the Meet Hour iOS SDK
([`MeetHourSDK`](https://cocoapods.org/pods/MeetHourSDK) on CocoaPods).

## Run it
Start the kit's web app first (`docker compose up` in the kit folder): the app gets its theme, use case and data from it.

```bash
cd mobile
pod install
open MeetHourKit.xcworkspace
```
In Xcode pick an iPhone simulator and press Run (⌘R). Always open the `.xcworkspace` (the CocoaPods workspace), not the
`.xcodeproj`. You need Xcode 16 or newer and CocoaPods (`brew install cocoapods` or `gem install cocoapods`).

**Where the app finds the kit server.** `apiUrl` in `kit.config.json` when it is set, else `http://localhost:<apiPort>`
(the iOS Simulator reaches your Mac as localhost; the kit generator writes the web stack's port as `apiPort`), else
`http://localhost:3000`. On a phone, set `apiUrl` to your Mac's address and the web app's port, for example
`http://192.168.1.20:3000`, or to your deployed web app (https). Plain http is allowed for `localhost` only
(`NSAppTransportSecurity` in `MeetHourKit/Info.plist`); use https for a deployed server.

**On a phone** pick your team under Signing & Capabilities (the project has no team set), then Run.

## How it is laid out
| Path | What |
|---|---|
| `kit.config.json`, `kit/catalog.json` | The kit's theme and use case, and the 22 themes and 18 use cases. Written by the kit generator; copied into the app when it is built (`kit.config.json` and the `kit` folder are in the app target's Copy Bundle Resources). Edit `kit.config.json`, not a copy. |
| `MeetHourKit/App/` | `MeetHourKitApp.swift` (app entry, the Meet Hour SDK set-up, the screen stack), `KitState.swift` (theme and use case from `GET /api/kit/config`, the bundled copy until the server answers, host sign-in), `Router.swift` (screens and `meethourkit://` links) |
| `MeetHourKit/API/` | `KitClient.swift`: the kit API client (`X-Booking-Token`, `X-Host-Code`, `X-Order-Token`; every failure becomes a `KitApiError` with the API's error code, or `network` / `timeout` with the URL it tried). `Models.swift`: the API's objects. |
| `MeetHourKit/Kit/` | Catalog and kit.config.json models, `{noun}` text filling, the theme tokens (`ThemeTokens.swift`, the same maths as the web kit's `lib/theme.ts`) |
| `MeetHourKit/Meeting/` | `JoinOptions.swift`: the join answer → the SDK's conference options (feature flags, pre-join page, token, passcode). `MeetingView.swift`: `MeetHourView` in SwiftUI with the meeting bar. |
| `MeetHourKit/Screens/` | Home, booking, waiting room (with the payment step), visit, ended, the shop, host dashboard (sign in, waiting, upcoming, new sessions, Observe silently), Meeting settings, webhooks, contacts, recordings, orders |
| `MeetHourKit/UI/` | Cards, buttons, chips, badges, alerts in the theme colours; Feather icons drawn from their SVG shapes (`Resources/feather.json`) |
| `MeetHourKit/Storage/KeychainStore.swift` | The host code and each booking's private guest token, in the iOS Keychain |
| `MeetHourKitTests/` | XCTest unit tests |

The theme and use case come from the kit server (`KIT_THEME`, `KIT_USE_CASE` in its `.env`); the bundled copy only
shows while the server cannot be reached. The name under the app icon comes from `kit.config.json` (`appName`, the
"My brand" name, or the theme's name): the "App name from kit.config.json" build phase writes it into the built app.

## Joining a meeting
The kit server decides everything about the meeting, including who is host: the host code gets a moderator token, a
booking token a participant token. The app asks it for a join answer (`POST /api/kit/bookings/{id}/join` for a guest,
`POST /api/kit/host/sessions/{id}/join` for the host, `.../observe` for a silent observer) and passes `domain` (the
SDK's server URL is `https://<domain>`, whatever domain the answer names: in demo mode the demo token's own),
`meetingId` (room), `jwt` (token), `passcode`, the display name, `conference.featureFlags` and the pre-join page setting
to `MeetHourConferenceOptions` (`MeetHourKit/Meeting/JoinOptions.swift`). Only the flags the mobile SDK acts on are
passed (recording, live streaming, tile view, invite, video sharing, toolbox, pre-join and welcome page); the meeting's
toolbar comes with the token. Leaving the meeting (the bar's Leave button or the meeting's own hang-up) opens the app's
ended screen.

The Meet Hour SDK stops at launch without two `Info.plist` entries, both in `MeetHourKit/Info.plist`:
`GADApplicationIdentifier` (it embeds the Google Mobile Ads SDK; the project has Google's published sample id, put your
own AdMob app id there if you have one) and `NSCalendarsUsageDescription`.

## Payments, shop and silent observer (kit API 1.1)
- **Paid bookings** (paid sessions, marketplace): the waiting room shows the payment step. With Stripe on the kit
  server, Pay opens Stripe Checkout in an in-app Safari sheet and the booking is checked again when the sheet closes.
  With test payments (no `STRIPE_SECRET_KEY`) it is paid at once and the app says "Test payment: no money is taken".
- **Products** (live shopping, fundraising): the shop on the home screen and, during the meeting, behind the bag (or
  heart) button in the meeting bar; Orders on the host dashboard. Orders bought on this device are remembered with
  their private order token, so their status shows in the shop.
- **Quality review**: Observe silently on the host dashboard's sessions.
- **Plans**: use cases that need the Meet Hour Webinar plan in live mode say so on the host dashboard.
- **Demo mode** schedules nothing ahead: the waiting room says the video room is made when the first person joins. In
  live mode the host dashboard marks sessions already scheduled on Meet Hour.

## Tests
```bash
cd mobile
xcodebuild test -workspace MeetHourKit.xcworkspace -scheme MeetHourKit -destination 'platform=iOS Simulator,name=iPhone 17'
```
(use any simulator from `xcrun simctl list devices available`). The tests cover the API base address, the theme
tokens of all 22 themes against the React Native app's own tokens (`MeetHourKitTests/Fixtures/rn-theme-tokens.json`)
and contrast in light and dark, text filling, the feature flags and SDK options from a join answer, the API client's
requests and error mapping (with a stubbed `URLProtocol`), the 1.1 endpoints, the Keychain store and the icons.

`ScreenMatrixTests` lays out every screen (home, booking, waiting room with the payment step, visit, ended, host
sign-in and dashboard, Meeting settings, webhooks, contacts, recordings, shop, orders) for every theme (the 22 and My
brand) × every use case, in light and dark, and checks that each shows that kit's texts in that theme's colours. It
takes a while; `TEST_RUNNER_KIT_MATRIX_LIMIT=20 xcodebuild test ...` checks only the first 20 kits.

## Updating the Meet Hour SDK
Change the version in `Podfile` and run `pod update MeetHourSDK`; commit the new `Podfile.lock`.
