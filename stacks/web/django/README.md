# Django web stack

The Meet Hour starter kit's web app and kit API in Django 5.2 (Python 3.10–3.13; the Docker image uses 3.12). It
implements [`contract/kit-api.md`](../../../contract/kit-api.md) 1.1 and renders the same pages as the Next.js and
Laravel stacks. In a kit this folder is `web/`.

## Layout
| Path | What |
|---|---|
| `manage.py`, `starterkit/settings.py`, `starterkit/urls.py`, `starterkit/wsgi.py` | The Django project. `settings.py` reads the kit folder's `../.env` when run without Docker (`starterkit/envfile.py`, read like docker compose reads it; values already set win). |
| `starterkit/kit/` | The one app (label `kit`): everything below. |
| `kitconfig.py` | Theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`, `kit/catalog.json`), my-brand, the environment, demo or live mode. |
| `theme.py` | Theme tokens (light and dark), the same maths as `web/nextjs/lib/theme.ts`. |
| `conference.py` | Conference UI Settings / Config Settings layering and the host's Meeting settings. |
| `service.py` | The kit API's logic: slots, bookings, waiting room, joins, payments and orders, host dashboard, observer, webhooks. |
| `meethour.py` | **The Meet Hour client**: access token and webhook signature through the Meet Hour Python SDK (`pymeethour`), the other calls over HTTPS (each says why). |
| `payments.py` | Test payments and Stripe Checkout (plain HTTPS), the `Stripe-Signature` check. |
| `api.py`, `urls.py` | The kit API views (`/api/kit/*`) and the webhook receivers (`/api/webhooks/meethour`, `/api/webhooks/stripe`). |
| `views.py`, `context.py`, `templates/kit/`, `templatetags/kit_tags.py` | The pages (ported from the Laravel Blade views): the theme CSS variables inline, Feather icons, the `#kit-data` JSON for the page scripts. |
| `models.py`, `migrations/` | Sessions, bookings, orders, webhook events, settings. SQLite in `data/kit.sqlite` (`/app/data` in Docker; `KIT_DB_PATH` moves it). |
| `public/` | Served at the site root by WhiteNoise: `css/kit.css` and `js/{kit,book,waiting,visit,host}.js` (the Laravel stack's files, plus the 1.1 pieces in the same style: the payment step, the shop with `js/home.js`, the host Orders tab, Observe silently and the plan badge, ported from the Next.js components; the 1.1 CSS rules are the Next.js `globals.css` ones), `themes/` (the 22 photos, written by the generator). |
| `tests/` | Django tests; Meet Hour and Stripe are faked where `requests` sends (`tests/base.py`). |

`kit/catalog.json`, `kit.config.json` and `public/themes/` are written by `scripts/create-kit.mjs` (git-ignored here).

## Run
In a kit: `cd web`. In the starter kits repository: once `node scripts/create-kit.mjs --in-place --stack django --theme
clinic --use-case telehealth` (from the repository root), then `cd stacks/web/django`.
```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 0.0.0.0:8000
```
Open http://localhost:8000 (host dashboard: `/host`, code `demo`). Switch the use case or theme with `KIT_USE_CASE=<key>` /
`KIT_THEME=<key>`. Demo tokens without the portal: `node scripts/verify/mock-demo-token.mjs 3399 &` and
`MEETHOUR_DEMO_TOKEN_URL=http://localhost:3399`.

Docker (in a kit): `docker compose up` builds the `Dockerfile` here: Gunicorn on `0.0.0.0:8000` as a non-root user,
`python manage.py migrate` at start, data in the `kit-data` volume.

Settings of this stack besides the kit's own `.env` values: `DJANGO_SECRET_KEY` (set it in production; without it a
new key is made at every start, and the kit signs nothing with it), `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS` (default
any host, so phones reach the kit by the computer's address), `DJANGO_SECURE_PROXY_SSL_HEADER=1` behind an HTTPS proxy.

## Test
```bash
python manage.py test
```
CI (`node scripts/stack.mjs ci django`) runs `pip install`, `manage.py check`, a missing-migrations check and the tests in
`python:3.12-slim`.

## Notes
- **Meet Hour SDK**: `pymeethour` 1.0.2 (PyPI) has login, schedule meeting, Generate JWT (contact based), contacts and
  recordings calls plus a webhook handler. The kit uses its login (the password grant, exactly the contract's body) and
  its webhook signature check. Its schedule call always sends `default_recording_storage`, its Generate JWT has no app
  user fields and always sends `contact_id`, its contacts / recordings bodies add `exclude_hosts` / `filter_by`, and it
  has no webinar or demo token calls, so those go to the REST API directly. Its HTTP errors come back as nothing (it
  prints them), which the kit reports as a sign-in problem.
- **CSRF**: the kit API is JSON for the pages, the mobile apps and the webhooks, so it takes no CSRF token. The host
  cookie is `SameSite=Lax`, and a change signed by the cookie must come from the kit's own origin when the browser sends
  an `Origin` header.
- **The webhook test** posts to the server's own listening address (`127.0.0.1:<SERVER_PORT>`); if that cannot be
  reached it checks the same signed body in-process.
- **Payments** (paid sessions, marketplace, live shopping, fundraising): test payments when `STRIPE_SECRET_KEY` is
  empty, else Stripe Checkout; `POST /api/webhooks/stripe` checks `Stripe-Signature` (`STRIPE_WEBHOOK_SECRET`, 300 s),
  and reading an unpaid booking or order asks Stripe when there is no webhook (local development). `STRIPE_API_BASE`
  points the Stripe calls elsewhere (a local stand-in).
- **Silent observer** (quality review): live meetings of that use case are scheduled with `ghost_owner: 1` and the
  observer's token is a moderator token for `MEETHOUR_USERNAME`; demo meetings show the observer as a guest.
