# Kit API (contract every starter kit backend implements)

Every kit has one backend (the web stack's own: Next.js API routes, Laravel routes, ...). The web pages and the mobile
app both call it, so any web stack works with any mobile stack. Base path `/api/kit`, JSON in and out, UTF-8.
Errors: HTTP 4xx/5xx with `{ "error": "<code>", "message": "<human text>" }`.

## Modes
- **live**: `MEETHOUR_CLIENT_ID`, `MEETHOUR_CLIENT_SECRET`, `MEETHOUR_USERNAME`, `MEETHOUR_PASSWORD` are set. Meetings are
  real meetings on that Meet Hour account (Meet Hour API v1.2).
- **demo**: any of them is empty. Sample data, and joining uses the portal's demo token
  (`MEETHOUR_DEMO_TOKEN_URL`, default `https://api.meethour.io/api/v1.2/starter-kits/demo/token`): a 10-minute test meeting.
  In demo mode joining is allowed at any time (no start-time check) so the whole flow can be tried in a minute.

## Theme and use case: the server decides
The backend resolves the theme and use case: `KIT_THEME` / `KIT_USE_CASE` in `.env` (the Meet Hour Studio download
writes `KIT_THEME` and, for "My brand", `KIT_BRAND_NAME`, `KIT_BRAND_PRIMARY`, `KIT_BRAND_ACCENT`, `KIT_BRAND_LOGO_URL`)
over `kit.config.json`. Mobile apps read the result from `GET /api/kit/config` at start and use their bundled
`kit.config.json` + catalog only while the server cannot be reached. They find the backend at `apiUrl` in their
`kit.config.json` (a phone: the computer's address or the deployed web app), else at the simulator's / emulator's host
(`localhost` / `10.0.2.2`) on `apiPort`, the web stack's port, which the kit generator writes there.

## Objects
```jsonc
// Session: one meeting (a booked slot, a class, a webinar, a queue call)
{ "id": "s_8f2k1", "title": "Video visit", "kind": "slot|group|webinar|queue", "startsAt": "2026-12-30T10:00:00Z",
  "durationMin": 30, "capacity": 1, "seatsLeft": 0, "status": "scheduled|live|ended", "hasMeeting": true }
// Booking: one guest's place in a session
{ "id": "b_k2j3h", "sessionId": "s_8f2k1", "name": "Jordan Reyes", "email": "jordan@example.com", "notes": "",
  "status": "booked|waiting|admitted|joined|left|cancelled", "createdAt": "...", "updatedAt": "..." }
// Join: what the Meet Hour SDKs need
{ "domain": "meethour.io", "meetingId": "MHR261230981", "jwt": "eyJ...", "passcode": "k3Q9xT2mPa",
  "apiKey": "a1b2...", "displayName": "Jordan Reyes", "role": "host|guest", "demo": true,
  "expiresAt": "2026-12-30T10:10:00Z", "scriptUrl": "https://api.meethour.io/libs/v2.4.6/external_api.min.js",
  "apiBase": "https://api.meethour.io", "conference": { "toolbar": [], "config": {}, "featureFlags": {} },
  "joinUrl": "https://meethour.io/MHR261230981?pcode=k3Q9xT2mPa&mt=eyJ..." }
// WebhookEvent (received from Meet Hour)
{ "id": "e_1", "type": "join_meeting|exit_meeting|save_meeting_recording|test", "meetingId": "...",
  "receivedAt": "...", "verified": true, "data": { } }
```
Ids are opaque strings. Times are ISO-8601 UTC. `seatsLeft` = capacity minus active bookings.

## Public endpoints
| Method, path | Body / query | Answer |
|---|---|---|
| `GET /api/kit/health` | | `{ ok, mode, theme, useCase, version }` |
| `GET /api/kit/config` | | `{ mode, appName, theme, useCase, brand, conference: { domain }, hostCodeHint }` (theme = the resolved theme with `photoUrl` absolute; `brand` = the brand used for my-brand kits, else null; `hostCodeHint` is `"demo"` in demo mode, else null) |
| `GET /api/kit/slots?date=YYYY-MM-DD` | one_to_one flows | `{ date, timezone, slots: [{ startsAt, available }] }`: every `durationMin` from 09:00 to 17:00 in `KIT_TIMEZONE`, weekdays, future only, taken slots `available:false` |
| `GET /api/kit/sessions` | group / webinar flows | `{ sessions: [Session] }` upcoming and live, soonest first |
| `POST /api/kit/bookings` | `{ name, email, notes?, startsAt? , sessionId? }` | `201 { booking, session, guestToken }` |
| `GET /api/kit/bookings/{id}` | header `X-Booking-Token` | `{ booking, session }` |
| `POST /api/kit/bookings/{id}/checkin` | header `X-Booking-Token` | `{ booking }` (status `waiting`) |
| `POST /api/kit/bookings/{id}/join` | header `X-Booking-Token` | `{ join }`, or `409 { error: "not_admitted" }` / `409 { error: "too_early", startsAt }` |

**Join flow: app users, never contacts.** No kit creates Meet Hour contacts or schedules with `attend`. Every join
token is Generate JWT (or the webinar role token / the demo token) for an app user: `app_user_id` = the kit's own id
for that person (`host` for the host, `guest-<booking id>` for a guest), `app_user_name`, `app_user_email`, and the
role the server decides (`is_host: 1` + `role: "moderator"` for the host, `is_host: 0` + `role: "participant"` for
everyone else). Id and role come from the kit's records (booking token, host sign-in), never from the request body.
Tokens are requested with the meeting owner's access token. The join answer carries `joinUrl` =
`https://<domain>/<meetingId>?pcode=<passcode>&mt=<jwt>`, that person's own link.

Booking rules: one_to_one needs `startsAt` (a free slot; creates the session), group/webinar need `sessionId` with seats
left (`409 full`), queue needs neither (a session starting now, booking status `waiting`). `name` 1-60 chars, `email`
valid (optional for queue). `guestToken` is a random secret (32+ bytes, url-safe); only its hash is stored.
Join rules: when the use case has `admit: true` the booking must be `admitted`; otherwise from `KIT_JOIN_EARLY_MINUTES`
(default 10) before the start to the end. Demo mode skips the time check. A successful join sets status `joined`.

## Host endpoints
Signed in with the host code (`HOST_ACCESS_CODE`, default `demo` in demo mode; required in live mode).
Web: `POST /api/kit/host/login { code }` sets an httpOnly, SameSite=Lax cookie; mobile sends `X-Host-Code: <code>`.
Wrong or missing code: `401 { error: "host_auth" }`.

| Method, path | Body | Answer |
|---|---|---|
| `POST /api/kit/host/login` | `{ code }` | `{ ok: true }` |
| `POST /api/kit/host/logout` | | `{ ok: true }` |
| `GET /api/kit/host/overview` | | `{ waiting: [{ booking, session }], upcoming: [{ session, bookings }], events: [WebhookEvent] (latest 20), mode }` |
| `POST /api/kit/host/sessions` | `{ title, startsAt, durationMin, capacity }` | `201 { session }` (group / webinar) |
| `POST /api/kit/host/bookings/{id}/admit` | | `{ booking }` (status `admitted`) |
| `POST /api/kit/host/sessions/{id}/join` | `{ name? }` | `{ join }` with role `host` (moderator) |
| `GET /api/kit/host/contacts` | | `{ contacts: [{ id, name, email }] }` (live: Meet Hour contacts; demo: sample) |
| `GET /api/kit/host/recordings` | | `{ recordings: [{ name, date, duration, meetingId }] }` (live: Meet Hour recordings; demo: none) |
| `POST /api/kit/host/webhook-test` | | `{ event }`: signs a sample `test` event with `MEETHOUR_WEBHOOK_SECRET` (demo: `demo-secret`) and posts it to the kit's own receiver |

## Meeting look and behaviour (Conference UI Settings + Config Settings)
Every join token carries the kit's conference settings, in the terms of the Meet Hour dashboard:
- `ui` = **Conference UI Settings** (Dashboard › Conference UI Settings): `TOOLBAR_BUTTONS`, colours
  (`ACCENT1_COLOR`, `SECONDARY_COLOR`, `ACCENT2_COLOR`, `BRAND_WATERMARK_BACKGROUND`), `APP_NAME`, `DEFAULT_LOGO_URL`,
  `DISABLE_TOURS` ... Sent as `ui_config`; Meet Hour merges it on top of the account's saved Conference UI Settings.
- `config` = **Config Settings** (Dashboard › Config Settings): `prejoinPageEnabled`, `disableEmail`,
  `requireDisplayName`, `enableClosePage`, `startAudioMuted`, `customResolution`. Sent as `config` only when the kit
  uses its own Config Settings (`configSource: "kit"`; always in demo mode). With `"account"` nothing is sent and the
  account's saved Config Settings apply (Meet Hour would otherwise replace them for that token).
- `meetingOptions` = Schedule Meeting `options` (`ALLOW_GUEST`, `WHITE_BOARD`, `ENABLE_BREAKOUT_ROOMS`, ...).

Layers, last wins: the use case preset (`catalog.useCases.<key>.conference`) → the theme colours (unless turned off)
→ `kit.config.json` `conference.account` (the customer's saved settings, added by the Studio download with
`account_settings=1`) → `kit.config.json` `conference.ui` / `conference.config` (chosen in the Studio configurator) →
the host's choices on the host dashboard's **Meeting settings** tab (kept in the kit's store).

| Method, path | Body | Answer |
|---|---|---|
| `GET /api/kit/host/conference` | | `{ settings: { toolbar, ui, config, meetingOptions, themeColors, configSource }, toolbar: [{ value, label }], configOptions: [...], mode }` |
| `POST /api/kit/host/conference` | `{ toolbar?, config?, themeColors?, configSource? }` (unknown values dropped) | `{ settings }` |
| `POST /api/kit/host/conference/reset` | | `{ settings }` (back to the use case preset) |

Every `join` answer also has `conference: { toolbar, config, featureFlags }`: the web embed passes `toolbar` and
`config` as `interfaceConfigOverwrite.TOOLBAR_BUTTONS` / `configOverwrite`; the mobile apps pass `featureFlags`
(`chat.enabled`, `raise-hand.enabled`, `recording.enabled`, `live-streaming.enabled`, `tile-view.enabled`,
`invite.enabled`, `video-share.enabled`, `close-captions.enabled`, `toolbox.enabled`, `prejoinpage.enabled`,
`welcomepage.enabled`) and `prejoinPageEnabled` to the Meet Hour mobile SDK.

## Webhook receiver
`POST /api/webhooks/meethour`. Verifies `X-Signature` = lowercase hex HMAC-SHA256 of the raw request body with
`MEETHOUR_WEBHOOK_SECRET` (demo: `demo-secret`), compared in constant time. Bad or missing signature: `401`, nothing
stored. Body `{ event_type, event_id, timestamp, data }`; `join_meeting` marks the matching session `live`. Answers
`200 { ok: true }`.

## Meet Hour calls (live mode)
- Access token: `POST {MEETHOUR_API_BASE}/oauth/token` `{ grant_type: "password", client_id, client_secret, username, password }`, kept until it expires.
- Schedule (one_to_one, group, queue): `POST /api/v1.2/meeting/schedulemeeting` `{ meeting_name, passcode, meeting_date: "dd-mm-yyyy", meeting_time: "hh:mm", meeting_meridiem: "AM|PM", timezone, duration_hr, duration_min, options: <meetingOptions>, is_show_portal: 0, send_calendar_invite: 0 }` → `data.meeting_id`.
- Join token: `POST /api/v1.2/getjwt` `{ meeting_id, app_user_id, app_user_name, app_user_email, is_host, role, ui_config, config? }` → `jwt` (no `contact_id`).
- Webinar: `POST /api/v1.2/webinar/schedule` `{ title, topic, startAt: "YYYY-MM-DD HH:mm", endAt, timezone }` → `room`;
  `webinar/registrants/create` `{ meeting_id, first_name, last_name, email }` on registration;
  `webinar/token` `{ room, role: "moderator"|"visitor", name, email, user_id }` → `jwt`.
- Contacts: `POST /api/v1.2/customer/contacts` `{ limit: 50, page: 1 }`; recordings: `POST /api/v1.2/customer/videorecordinglist` `{ limit: 20, page: 1 }`.
- Demo: `POST {MEETHOUR_DEMO_TOKEN_URL}` `{ role: "host"|"guest", name, meeting_id?, lobby?, ui_config, config, options }`; the session keeps the
  returned `meeting_id` while it is valid (a new one after it expires).

## Environment (.env)
`MEETHOUR_CLIENT_ID`, `MEETHOUR_CLIENT_SECRET`, `MEETHOUR_USERNAME`, `MEETHOUR_PASSWORD`, `MEETHOUR_API_KEY`,
`MEETHOUR_WEBHOOK_SECRET`, `MEETHOUR_API_BASE` (https://api.meethour.io), `MEETHOUR_CONFERENCE_DOMAIN` (meethour.io),
`MEETHOUR_SDK_RELEASE` (v2.4.6), `MEETHOUR_DEMO_TOKEN_URL`, `HOST_ACCESS_CODE`, `KIT_THEME`, `KIT_USE_CASE`,
`KIT_TIMEZONE` (UTC), `KIT_JOIN_EARLY_MINUTES` (10), `KIT_PUBLIC_URL` (http://localhost:3000).
