# Core Java web stack (Servlets / JSP)

The kit's web app and kit API (`contract/kit-api.md`, 1.1) on plain Jakarta Servlets (6.1) and JSP (4.0), no
framework: embedded Tomcat 11 in one runnable jar (Java 21, Maven). Server-rendered JSP pages with the same plain
JavaScript and CSS as the Laravel stack, SQLite through JDBC, and the Meet Hour calls in one class. In a kit this
folder is `web/`.

## Run
```bash
./mvnw -q package -Dmaven.test.skip=true && java -jar target/kit.jar   # http://localhost:8080 (Java 21 or newer)
./mvnw test                                                            # JUnit 5, the app on a free port, no network needed
PORT=8181 java -jar target/kit.jar                                     # another port
```
The wrapper downloads Maven the first time (or use your own `mvn`). Run the jar from this folder: it reads
`kit.config.json` and `kit/catalog.json` from the working directory, and without Docker also the kit folder's `.env`
(one level up, next to `docker-compose.yml`); variables that are already set win. `docker compose up` in the kit
folder builds the `Dockerfile` here (multi-stage, non-root user, health check on `/api/kit/health`, data in the
`/app/data` volume).

Payments: without `STRIPE_SECRET_KEY` the kit takes test payments (nothing is charged); with it, Stripe Checkout over
plain HTTPS (`Stripe.java`; `STRIPE_API_BASE` points it at a local stand-in if you need one) and the
`/api/webhooks/stripe` receiver (`STRIPE_WEBHOOK_SECRET`).

Developing inside the starter kits repository: `node scripts/create-kit.mjs --in-place --stack java-servlet` writes
`kit/catalog.json`, `kit.config.json` and the theme photos (`src/main/webapp/themes`) into this folder (git-ignored).
Switch the use case or theme with `KIT_USE_CASE=<key>` / `KIT_THEME=<key>` in the environment.

## Layout
| Path | What |
|---|---|
| `src/main/java/io/meethour/starterkit/Main.java` | Starts the app (`PORT`, default 8080, on 0.0.0.0) |
| `.../KitServer.java` | Embedded Tomcat: the servlets, JSP support, the web root from the jar, the themed 404 |
| `.../App.java` | The parts wired by hand (no framework) |
| `.../web/ApiServlet.java` | `/api/kit/*` (every route of the contract), `/api/webhooks/meethour`, `/api/webhooks/stripe`; host sign-in, JSON errors |
| `.../web/PageServlet.java`, `Pages.java` | The pages: which JSP, its texts and its `#kit-data` JSON |
| `.../kit/Kit.java` | Theme, use case, texts, payments and the environment (`.env` over `kit.config.json`) |
| `.../kit/KitEnv.java` | Settings from the environment or the kit folder's `.env` |
| `.../kit/Theme.java` | Light and dark colour tokens (the same maths as every other kit stack) |
| `.../kit/Conference.java` | Conference UI Settings / Config Settings layering, the host's Meeting settings, feature flags, the observer toolbar |
| `.../kit/KitService.java` | The kit API's logic: slots, bookings, waiting room, joining, payments and orders, host dashboard, observer, webhooks |
| `.../kit/MeetHour.java` | **The Meet Hour client**: access token, schedule meeting / webinar, getjwt for app users, webinar token, contacts, recordings, demo token, webhook signature |
| `.../kit/Stripe.java` | Stripe Checkout over plain HTTPS and the `Stripe-Signature` check |
| `.../kit/Store.java` | SQLite through JDBC (`data/kit.sqlite`, or `KIT_DB_PATH`; tables made at the first use); swap it for your database |
| `.../kit/Http.java` | Outgoing HTTP (`java.net.http.HttpClient`); tests replace the transport |
| `src/main/webapp/WEB-INF/jsp/`, `WEB-INF/tags/` | The JSP pages (JSTL); `layout.tag` is the frame, `shop.tag` the shop panel |
| `src/main/webapp/css`, `js/` | `kit.css` and `js/{kit,book,waiting,visit,host,shop}.js`: the Laravel stack's files as they are |
| `kit/`, `kit.config.json`, `src/main/webapp/themes/` | Written by `scripts/create-kit.mjs`; the catalog and config are read at runtime, the photos go into the jar |

The web root (`src/main/webapp`) is packed into the jar as `META-INF/resources` and served from there
(`target/classes` while developing); Jasper compiles each JSP at its first request.

## Meet Hour SDK
The Meet Hour Java SDK (`go.meethour.io.javasdk:meethour_sdk` 1.0.0) comes from Meet Hour's Maven repository
(`https://repo.meethour.io/maven/releases/`, declared in `pom.xml` after Maven Central). That repository has the jar
but no POM for it, so Maven prints "The POM ... is missing" and Gson, its one dependency, is listed in `pom.xml`.
The kit uses the SDK's request bodies where they match the contract (`LoginType` for the access token,
`RecordingsList` for the recordings list). Everything else calls the REST API through `Http`, with a one-line reason in
`MeetHour.java`: the SDK's transport has a fixed base URL (no `MEETHOUR_API_BASE`) and drops the HTTP status,
`GenerateJwt` has no app user fields, `ScheduleMeetingType` cannot set the duration, `ContactsType` ignores its limit
and page, and the SDK has no webinar, demo token or webhook calls.

The meeting itself is embedded with the Meet Hour External API script (`external_api.min.js`) by `js/kit.js`.
