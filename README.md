# Meet Hour Starter Kits

Complete, ready-to-run video apps built on [Meet Hour](https://meethour.io): a **web app and a mobile app for every
use case**, themed for your industry, running in one command. Pick them in the Meet Hour developer area
(**Developers › Starter kits**) or build one from this repository.

- **22 industry themes**: the same themes as the Meet Hour dashboard (Custom Settings › Themes): Education, E-Learning,
  Hospital, Clinic, Dental care, Therapy and counselling, Yoga and wellness, Fitness and gym, Business, Coaching and
  consulting, Law firm, Non-profit and community, Faith community, Events and webinars, Restaurant and café, Real
  estate, Salon and spa, Travel and tours, Pet care and vet, Music school, Kids and daycare, Tech and startups. Plus
  **My brand**: your own branded site's colours, logo and texts.
- **Use cases**: Telehealth with waiting room, Book a video appointment, Online classroom, Webinar with registration
  (available now); Website video support, Interviews and hiring, Paid sessions, Sales demos, Town hall and live stream,
  Virtual tours, Remote inspection, Live shopping, Marketplace consultations, Citizen and member services, Team
  meetings, Fundraising, White-label, Quality review (coming next). Any theme works with any use case.
- **Technologies**: a kit is one web stack (with its own backend) plus one mobile stack. Available now:
  - web: **Next.js**, **Laravel**, **React + Node.js**, **Angular**, **Vue.js**, **Node.js (Express)**, **Django**,
    **ASP.NET Core**, **Spring Boot**;
  - mobile: **React Native**, **Flutter**, **Android (Kotlin)**, **iOS (Swift)**.

  Coming in batches, every technology Meet Hour offers:
  - batch 3: Core PHP, CodeIgniter, WordPress, Python / Flask, FastAPI, Java (Servlets / JSP), ASP.NET MVC 5, Blazor; Android (Java), iOS (Objective-C);
  - batch 4: jQuery, JavaScript / HTML, Sails.js, Go, Ruby on Rails, Flutter Web;
  - batch 5: Nuxt, SvelteKit, NestJS, Symfony, Remix, Astro, Laravel + Inertia / Livewire, Phoenix, Rust (Axum), htmx, Shopify app, Drupal module; Ionic + Capacitor, .NET MAUI, Kotlin Multiplatform; Electron and Tauri (desktop).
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

Open the web app on its stack's port: http://localhost:3000 (Next.js, React + Node.js, Node.js Express), 8000
(Laravel, Django), 4200 (Angular), 5173 (Vue.js), 5000 (ASP.NET Core) or 8080 (Spring Boot). Host dashboard: `/host`,
code `demo` in demo mode. The mobile app: see the kit's README (React Native, `flutter run`, Android Studio or
`./gradlew installDebug`, Xcode after `pod install`); it finds the web app on that port.

## Every kit has
| | |
|---|---|
| Pages | Home (theme photo and texts), booking (slots, timetable, registration or queue), waiting room, video call with the embedded Meet Hour meeting, host dashboard (admit, start as host, Meeting settings, webhooks, contacts, recordings) |
| Backend | The kit API ([contract/kit-api.md](contract/kit-api.md)): access token, schedule meeting, join tokens (Generate JWT with `ui_config` / `config`), webinars, contacts, recordings, webhook receiver with HMAC-SHA256 signature check |
| Mobile | The same screens with the Meet Hour mobile SDK (React Native, Flutter, native Android in Kotlin or native iOS in Swift), theme tokens, light and dark |
| Run | `docker compose up` for the web app and API (every web stack), one command per mobile stack |
| Quality | Tests per stack, a smoke test of the whole flow ([scripts/smoke.mjs](scripts/smoke.mjs)), CI building every stack for each use case, overflow-checked pages at 390–1920 px in light and dark |

## Repository
| Path | What |
|---|---|
| `catalog/manifest.json` | The portal's starter kits manifest (`php artisan starter-kits:manifest`): themes, use cases, stacks |
| `catalog/use-case-texts.json` | The kits' UI texts per flow and use case |
| `catalog/kit-catalog.json` | What the apps read, built by `node scripts/build-catalog.mjs` |
| `catalog/photos/` | Theme photos (Unsplash licence, [credits](catalog/photos/CREDITS.md)) |
| `contract/kit-api.md` | The kit API every web backend implements and every mobile app calls |
| `stacks/web/<stack>/`, `stacks/mobile/<stack>/` | One template per stack; themes and use cases are data, never copies |
| `stacks/*/<stack>/kit-stack.json` | How a stack goes into a kit: port, where the catalog and photos go, Docker data folder, README commands |
| `scripts/create-kit.mjs` | Assemble a kit; `--in-place [--only <stack>]` to develop inside a stack |
| `scripts/package-release.mjs` | Release archives (`<web>-<mobile>.zip`) the portal's download endpoint serves |
| `.github/workflows/ci.yml` | The CI matrix |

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
