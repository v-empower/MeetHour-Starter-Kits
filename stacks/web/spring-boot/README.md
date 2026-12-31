# Spring Boot web stack

The kit's web app and kit API (`contract/kit-api.md`, 1.1) in one Spring Boot 3.5 app (Java 21, Maven). Server-rendered
pages (Thymeleaf) with the same plain JavaScript and CSS as the Laravel stack, a JSON file store, and the Meet Hour
calls in one class. In a kit this folder is `web/`.

## Run
```bash
./mvnw spring-boot:run            # http://localhost:8080 (Java 21 or newer; the wrapper downloads Maven)
./mvnw test                       # JUnit 5 + MockMvc, no network needed
./mvnw package && java -jar target/kit.jar
```
Without Docker the app also reads the kit folder's `.env` (one level up, next to `docker-compose.yml`); variables that
are already set win. `docker compose up` in the kit folder builds the `Dockerfile` here (multi-stage, non-root user,
health check on `/api/kit/health`, data in the `/app/data` volume).

Payments: without `STRIPE_SECRET_KEY` the kit takes test payments (nothing is charged); with it, Stripe Checkout over
plain HTTPS (`Stripe.java`; `STRIPE_API_BASE` points it at a local stand-in if you need one) and the
`/api/webhooks/stripe` receiver (`STRIPE_WEBHOOK_SECRET`).

Developing inside the starter kits repository: `node scripts/create-kit.mjs --in-place --stack spring-boot` writes
`kit/catalog.json`, `kit.config.json` and the theme photos (`public/themes`) into this folder (git-ignored). Switch
the use case or theme with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>` in the environment.

## Layout
| Path | What |
|---|---|
| `src/main/java/io/meethour/starterkit/kit/Kit.java` | Theme, use case, texts, payments and the environment (`.env` over `kit.config.json`) |
| `.../kit/KitEnv.java` | Settings from the environment or the kit folder's `.env` |
| `.../kit/Theme.java` | Light and dark colour tokens (the same maths as every other kit stack) |
| `.../kit/Conference.java` | Conference UI Settings / Config Settings layering, the host's Meeting settings, feature flags, the observer toolbar |
| `.../kit/KitService.java` | The kit API's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, observer, webhooks |
| `.../kit/MeetHour.java` | **The Meet Hour client**: access token, schedule meeting / webinar, getjwt for app users, webinar token, contacts, recordings, demo token, webhook signature |
| `.../kit/Stripe.java` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `.../kit/Store.java` | The JSON file store (`data/kit-store.json`, or `KIT_STORE_PATH`); swap it for your database |
| `.../kit/Http.java` | Outgoing HTTP (`java.net.http.HttpClient`); tests replace the transport |
| `.../web/KitApiController.java`, `WebhookController.java` | `/api/kit/*`, `/api/webhooks/meethour`, `/api/webhooks/stripe` |
| `.../web/PageController.java`, `Layout.java` | The pages and their `#kit-data` JSON |
| `src/main/resources/templates/` | Thymeleaf pages (`layout.html` is the frame) |
| `src/main/resources/static/` | `css/kit.css` and `js/{kit,book,waiting,visit,host}.js`: the Laravel stack's files, plus the 1.1 pieces in the same style (payment step in `waiting.js`, shop in `kit.js`, Orders tab, plan badge and Observe silently in `host.js` / `visit.js`, the Next.js 1.1 CSS rules) |
| `kit/`, `kit.config.json`, `public/themes/` | Written by the kit generator; read from the working directory at runtime |

## Meet Hour SDK
The Meet Hour Java SDK (`go.meethour.io.javasdk:meethour_sdk` 1.0.0) comes from Meet Hour's Maven repository
(`https://repo.meethour.io/maven/releases/`, declared in `pom.xml` after Maven Central). That repository has the jar
but no POM for it, so Maven prints "The POM ... is missing" and Gson, its one dependency, is listed in `pom.xml`.
The kit uses the SDK's request bodies where they match the contract (`LoginType` for the access token,
`RecordingsList` for the recordings list). Everything else calls the REST API through `Http`, with a one-line reason in
`MeetHour.java`: the SDK's transport has a fixed base URL (no `MEETHOUR_API_BASE`) and drops the HTTP status,
`GenerateJwt` has no app user fields, `ScheduleMeetingType` cannot set the duration, `ContactsType` ignores its limit
and page, and the SDK has no webinar, demo token or webhook calls.

The meeting itself is embedded with the Meet Hour External API script (`external_api.min.js`) by `static/js/kit.js`.
