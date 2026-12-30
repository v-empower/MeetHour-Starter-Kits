# Changelog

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
