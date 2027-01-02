# Meet Hour Starter Kits

Complete, ready-to-run video apps built on [Meet Hour](https://meethour.io): a **web app and a mobile app for every
use case**, themed for your industry, running in one command. Pick them in the Meet Hour developer area
(**Developers › Starter kits**) or build one from this repository.

- **22 industry themes**: the same themes as the Meet Hour dashboard (Custom Settings › Themes): Education, E-Learning,
  Hospital, Clinic, Dental care, Therapy and counselling, Yoga and wellness, Fitness and gym, Business, Coaching and
  consulting, Law firm, Non-profit and community, Faith community, Events and webinars, Restaurant and café, Real
  estate, Salon and spa, Travel and tours, Pet care and vet, Music school, Kids and daycare, Tech and startups. Plus
  **My brand**: your own branded site's colours, logo and texts.
- **18 use cases**:
  - Telehealth with waiting room, Book a video appointment, Online classroom, Webinar with registration;
  - Website video support, Interviews and hiring, Paid sessions, Sales demos, Town hall and live stream;
  - Virtual tours, Remote inspection, Live shopping, Marketplace consultations, Citizen and member services;
  - Team meetings, Fundraising, White-label, Quality review.

  Any theme works with any use case. Paid sessions, marketplace, live shopping and fundraising take payments: Stripe
  Checkout on your own Stripe account, or test payments without a key. Quality review has a silent observer (Meet Hour
  Ghost mode). White-label shows no Meet Hour branding. See [Use case features](contract/kit-api.md#use-case-features).
- **Technologies**: a kit is one web stack (with its own backend) plus one mobile or desktop app. Every stack's state
  is in its `kit.stack.json`, and what is proven for every theme × use case is in [coverage/](coverage/README.md).
  - **Web, available**: Next.js, React + Node.js, Angular, Vue.js, Node.js (Express), NestJS, Sails.js, htmx
    (Node.js), jQuery (Node.js), JavaScript / HTML (Node.js), Nuxt, SvelteKit, Remix, Astro, Laravel, Laravel + Inertia (Vue), Core PHP, CodeIgniter,
    Symfony, WordPress, Drupal, Django, Python / Flask, FastAPI, Java (Servlets / JSP), Spring Boot, ASP.NET Core, Blazor
    (.NET), Go, Ruby on Rails, Phoenix (Elixir), Rust (Axum).
  - **Mobile, available**: React Native 0.84 and Flutter.
  - **Built, proven on devices before they are marked available**: Android (Java), Android (Kotlin), iOS
    (Objective-C), iOS (Swift), Ionic + Capacitor, Kotlin Multiplatform, .NET MAUI; Electron and Tauri (desktop).
  - **Coming**: Flutter Web. ASP.NET MVC 5 (Windows only) and the Shopify app (needs a Shopify Partner store) are
    parked; their folders say why.
- **Meet Hour settings built in**: every meeting follows your **Conference UI Settings** (toolbar buttons, colours,
  logo, tours) and **Config Settings** (pre-join page, e-mail field, video quality, start muted). Each use case starts
  from a sensible preset, the theme colours flow into the meeting, and the kit's host dashboard has a **Meeting
  settings** editor. See [contract/kit-api.md](contract/kit-api.md#meeting-look-and-behaviour-conference-ui-settings--config-settings).
- **Demo mode**: runs without keys (sample data and a 10-minute test meeting from the Meet Hour portal). Add your
  Client ID and Client Secret to use your own account.

## Try a kit

```bash
node scripts/create-kit.mjs --theme clinic --use-case telehealth --web nextjs --mobile react-native
cd out/clinic-telehealth
cp .env.example .env
docker compose up
```

Open http://localhost:3000 (Laravel kits: http://localhost:8000). Host dashboard: `/host`, code `demo` in demo mode.
The mobile app: see the kit's README (`cd mobile && npm install && cd ios && pod install && cd .. && npx react-native run-ios`, or `flutter run`).

## Every kit has
| | |
|---|---|
| Pages | Home (theme photo and texts), booking (slots, timetable, registration or queue), waiting room, payment step (paid use cases), shop (live shopping, fundraising), video call with the embedded Meet Hour meeting, host dashboard (admit, start as host, observe silently, orders, Meeting settings, webhooks, contacts, recordings) |
| Backend | The kit API ([contract/kit-api.md](contract/kit-api.md), version 1.1): access token, schedule meeting, join tokens for app users (Generate JWT with `ui_config` / `config`), webinars, contacts, recordings, payments and orders (Stripe Checkout or test payments), webhook receivers with signature checks (Meet Hour `X-Signature`, Stripe `Stripe-Signature`) |
| Mobile | The same screens with the Meet Hour mobile SDK (React Native or Flutter), theme tokens, light and dark |
| Run | `docker compose up` for the web app and API, one command per mobile stack |
| Quality | Tests per stack, a smoke test of the whole flow for all 18 use cases ([scripts/smoke.mjs](scripts/smoke.mjs), run by [scripts/stack.mjs](scripts/stack.mjs) locally and in CI), overflow-checked pages at 390–1920 px in light and dark ([scripts/verify/overflow.mjs](scripts/verify/overflow.mjs)) |

## Repository
| Path | What |
|---|---|
| `catalog/manifest.json` | The portal's starter kits manifest (`php artisan starter-kits:manifest`): themes, use cases, stacks |
| `catalog/use-case-texts.json` | The kits' UI texts per flow and use case |
| `catalog/kit-catalog.json` | What the apps read, built by `node scripts/build-catalog.mjs` |
| `catalog/photos/` | Theme photos (Unsplash licence, [credits](catalog/photos/CREDITS.md)) |
| `contract/kit-api.md` | The kit API every web backend implements and every mobile app calls |
| `stacks/web/<stack>/`, `stacks/mobile/<stack>/` | One template per stack, described by its `kit.stack.json` ([how to add a stack](stacks/README.md)); themes and use cases are data, never copies |
| `scripts/create-kit.mjs` | Assemble a kit; `--in-place` to develop inside a stack; `--part web` or `--part mobile` for one half |
| `scripts/stack.mjs` | `list`, `ci <stack>` (install, tests, build in the stack's Docker image) and `smoke <stack>` (`docker compose up` + the smoke test for all 18 use cases) |
| `scripts/package-release.mjs` | Release archives the portal's download endpoint serves: one per stack (`web-<id>.zip`, `mobile-<id>.zip`), unzipped together into one kit, plus `manifest.json` |
| `scripts/verify/` | Overflow check (Chrome, 390–1920 px, light and dark) and a stand-in for the portal's demo token |
| `.github/workflows/ci.yml` | The CI matrix, built from the stack descriptors |

### Update the themes
The themes come from the Meet Hour portal. After a theme changes there:
```bash
php artisan starter-kits:manifest --output=/path/to/MeetHour-Starter-Kits/catalog/manifest.json   # in the portal
node scripts/build-catalog.mjs
```
and copy changed photos from the portal's `public/images/branded/photos/`.

## Links
- API reference: https://portal.meethour.io/docs/api
- SDKs and examples: https://github.com/v-empower/MeetHour-Web-MobileSDKs
- Help center: https://kb.meethour.io

Licence: Apache-2.0 (code). Photos: Unsplash licence.
