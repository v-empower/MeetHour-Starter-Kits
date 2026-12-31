# Blazor stack (web)

The `blazor` web stack of the Meet Hour starter kits: a .NET 10 **Blazor Web App** (Razor components rendered on the
server, interactive server components where a page updates live) with **minimal API** endpoints for the kit API, so it
implements `contract/kit-api.md` 1.1 of the starter kits repository. A kit made with this stack has it in `web/`; the
kit's own README is written by `scripts/create-kit.mjs`.

## Layout
| Path | What |
|---|---|
| `Program.cs` | Host setup: the kit folder's `.env`, Razor components (interactive server), static files, the kit API, the 404 page, port 5090 |
| `Api/KitApi.cs` | Every `/api/kit/*` route, the Meet Hour and Stripe webhook receivers, host sign-in (cookie or `X-Host-Code`), error answers |
| `Core/KitService.cs` | The kit API's logic: slots, sessions, bookings, waiting room, joining, payments and orders, silent observer, host dashboard, webhooks |
| `Core/MeetHourClient.cs` | The Meet Hour API v1.2 client (access token, schedule meeting with `ghost_owner` for observer use cases, getjwt for app users with `ui_config.applyMeetingSettings: "true"`, webinar, contacts, recordings, demo token, webhook signature) |
| `Core/StripeClient.cs` | Stripe Checkout over plain HTTPS (form-encoded, no SDK) and the `Stripe-Signature` check |
| `Core/Conference.cs` | Conference UI Settings / Config Settings layering and the host's Meeting settings |
| `Core/KitStore.cs` | The SQLite store (`data/kit.sqlite`, `KIT_DB_PATH` to move it) with Microsoft.Data.Sqlite: sessions, bookings, orders, webhook events, settings |
| `Core/Kit.cs`, `Core/KitEnv.cs`, `Core/DotEnv.cs` | Theme, use case, payments and products from `kit/catalog.json` + `kit.config.json` + `.env`; the settings |
| `Core/ThemeTokens.cs`, `Core/Icons.cs`, `Core/Money.cs`, `Core/KitTime.cs`, `Core/JsonX.cs` | Light and dark theme tokens (the same colour maths as the other stacks), Feather icons, prices, times and time zones, JSON helpers |
| `Components/App.razor`, `Components/Layout/MainLayout.razor` | The document (theme CSS variables, light / dark), header, footer, scripts |
| `Components/Pages/` | The pages, ported from the Laravel stack's Blade views: home, booking, waiting room, meeting, host dashboard, the host's meeting page and Observe silently, 404 |
| `Components/Interactive/` | Interactive server components: `WaitingRoom` (checks the booking every 4 s, the payment step), `HostDashboard` (tabs, Admit, Start, Observe silently, orders, webhooks, new sessions; refreshed every 5 s), `HostSettings` (Meeting settings) |
| `Components/Shared/` | The shop panel, the page data for the scripts (`#kit-data`), the not-found card |
| `wwwroot/css/kit.css`, `wwwroot/js/kit.js`, `book.js`, `visit.js`, `shop.js` | The Laravel stack's `public/css/kit.css` and `public/js/*.js` as they are: booking form, meeting embed (External API script, `configOverwrite.toolbarButtons`), shop |
| `tests/MeetHourKit.Tests/` | xUnit: the kit logic and every route (WebApplicationFactory), the pages over HTTP, the components with bUnit (every theme × use case), Meet Hour and Stripe faked |

`kit/catalog.json`, `kit.config.json` and `wwwroot/themes/*.jpg` are written by `scripts/create-kit.mjs` (git-ignored here):
`node scripts/create-kit.mjs --in-place --stack blazor --theme clinic --use-case telehealth`.

## How the pages work
- Home, booking and the meeting pages are rendered on the server (static server-side rendering) and use the plain
  scripts in `wwwroot/js`, which call the kit API: the same files as the Laravel and Flask stacks.
- The waiting room and the signed-in host dashboard are **interactive server components** (`@rendermode
  InteractiveServer`): rendered on the server first, then live over the Blazor circuit (`_framework/blazor.web.js`,
  only on those two pages). They call `KitService` directly, not over HTTP.
- The host signs in with a plain form post (`Pages/Host.razor`, antiforgery token) that sets the httpOnly `kit_host`
  cookie; the dashboard is only rendered for a signed-in host. **Sign out** posts to `/host/logout`.
- Enhanced navigation is off (`data-enhance-nav="false"`), so every link loads its page and its scripts.
- A circuit is a WebSocket to the server (long polling when WebSockets are blocked). Behind a reverse proxy, forward
  WebSocket upgrades; with more than one server instance, use sticky sessions for the waiting room and the dashboard.

## Run and test
Needs the .NET 10 SDK.
```bash
dotnet run                                  # http://localhost:5090 (in a kit: cd web first; it reads ../.env)
dotnet test tests/MeetHourKit.Tests         # the tests
docker build -t kit-blazor . && docker run -p 5090:5090 kit-blazor
```
Another port: `ASPNETCORE_URLS=http://localhost:5091 dotnet run` (and set `KIT_PUBLIC_URL` to match). Demo tokens
without the portal while developing: `node scripts/verify/mock-demo-token.mjs 3399 &` and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`; switch the use case with `KIT_USE_CASE=<key>`. The app's data
protection keys (antiforgery tokens, the interactive components) are kept next to the SQLite file, in `data/keys`.

## Meet Hour .NET SDK
The kit references [`meethour`](https://www.nuget.org/packages/meethour) 1.0.1 (it targets net7.0 and runs on net10.0)
for the access token request (its `Login` model is the contract's body) and its `ApiConstants` defaults
(`MEETHOUR_API_BASE`, `MEETHOUR_CONFERENCE_DOMAIN`, `MEETHOUR_SDK_RELEASE`). Requests go through the kit's own
`HttpClient` in `Core/MeetHourClient.cs`: the SDK has no call for the demo token, the webinar endpoints or Generate
JWT for app users (its `GenerateJwt` sends `contact_id`), and its `MHApiService` always posts to `https://api.meethour.io`
and cannot take an `HttpClient`.

The meeting embed is the Meet Hour External API script (`external_api.min.js`, from the join answer's `scriptUrl`) in
`wwwroot/js/kit.js`.
