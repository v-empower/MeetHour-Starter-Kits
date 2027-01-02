# Changelog

## 1.1.0 (unreleased)
- All 18 use cases: Telehealth, Booking, Classroom, Webinar, Support queue, Interviews, Paid sessions, Sales demos,
  Town hall, Virtual tours, Field help, Live shopping, Marketplace, Citizen services, Team meetings, Fundraising,
  White-label and Quality review, each with its pages, flow and demo data from `catalog/kit-catalog.json`.
- Kit API 1.1 (`contract/kit-api.md`): paid bookings and a shop with Stripe Checkout (or test payments without a key),
  orders, the Stripe webhook, the silent observer (Ghost mode in live mode), the white-label preset, Webinar plan
  checks, and join tokens by role (host moderator, guest participant, no host token without the host code).
- 33 web stacks proven for every theme × use case (CI, smoke test of all 18 use cases, all themes, no overflow from
  390 to 1920 px in light and dark): see the Technologies list in the README and `coverage/`. Flutter Web draws its
  pages on a canvas, so its layout is proven by Flutter widget tests and screenshots as well as the DOM check.
- New apps: Android (Java), Android (Kotlin), iOS (Objective-C), iOS (Swift), Ionic + Capacitor, Kotlin Multiplatform,
  .NET MAUI, Electron and Tauri.
- One archive per stack (`web-<stack>.zip`, `mobile-<stack>.zip`) plus `manifest.json` with the coverage matrix; the
  Meet Hour portal puts the theme and use case in.
- Every Meet Hour address is the live one (`api.meethour.io`, the `meethour.io` conference).

## 1.0.0
- 22 Meet Hour dashboard themes and "My brand" (set with `KIT_THEME` / `KIT_BRAND_*` in `.env`).
- Use cases: Telehealth with waiting room, Book a video appointment, Online classroom, Webinar with registration.
- Web: Next.js and Laravel, each with the kit API and a webhook receiver. Mobile: React Native 0.84 and Flutter, with
  the Meet Hour mobile SDKs. 16 kits (use case × web × mobile), each a `<use_case>-<web>-<mobile>.zip` in this release.
- People join as app users (Generate JWT with your own user id, name and role), never as Meet Hour contacts.
- Meetings follow Meet Hour's Conference UI Settings and Config Settings: use case presets, theme colours and the host
  dashboard's Meeting settings.
- Demo mode with a 10-minute test meeting; live mode with your Meet Hour account. `docker compose up` for the web app.
- Known: the mobile apps pin the Meet Hour Android SDK to 5.0.25 (5.0.27 crashes when a meeting opens), and the React
  Native app uses the Meet Hour React Native SDK from git (its iOS feature-flag fix is not on npm yet).
