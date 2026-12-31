"""
The kit API (contract/kit-api.md, 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers. The web pages and
the mobile app both call it. JSON in and out, never cached; errors are { error, message } (starterkit/__init__.py turns
KitError and MeetHourError into those). The logic is in starterkit/service.py.

The host signs in with the host code: POST /api/kit/host/login sets the kit_host cookie (web), or every request sends
X-Host-Code (mobile). The host cookie needs no CSRF token: it is SameSite=Lax (other sites cannot send it with a POST),
and a cookie-signed change must also come from the kit's own origin when the browser says where it comes from (Origin).
"""
import json
import os
import threading
import time
from functools import wraps
from urllib.parse import urlsplit

from flask import Blueprint, jsonify, request

from . import conference as look
from . import kitconfig as kit
from . import service
from .errors import KitError

bp = Blueprint('api', __name__, url_prefix='/api')

COOKIE = 'kit_host'
COOKIE_MAX_AGE = 12 * 60 * 60


def _body() -> dict:
    """The JSON body as a dict; anything that is not a JSON object counts as {}."""
    try:
        data = json.loads(request.get_data() or b'{}')
    except (ValueError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def origin() -> str:
    """KIT_PUBLIC_URL, else the address the request came in on (absolute links: the theme photo, Stripe's way back)."""
    return kit.public_url() or request.host_url.rstrip('/')


def _booking_token() -> str | None:
    return request.headers.get('X-Booking-Token') or request.args.get('token') or None


def _same_origin() -> bool:
    """A browser's Origin (sent with every POST) must be the kit's own address; no Origin = not a browser page."""
    sent = request.headers.get('Origin')
    if not sent:
        return True
    allowed = {request.host.lower()}
    if kit.public_url():
        allowed.add(urlsplit(kit.public_url()).netloc.lower())
    return urlsplit(sent).netloc.lower() in allowed


def is_host() -> bool:
    if service.host_allowed(request.headers.get('X-Host-Code'), None):
        return True
    if service.host_allowed(None, request.cookies.get(COOKIE)):
        return request.method in ('GET', 'HEAD') or _same_origin()
    return False


def host_only(fn):
    """Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); else 401 host_auth."""
    @wraps(fn)
    def view(*args, **kwargs):
        if not is_host():
            raise KitError('host_auth', 'Sign in with the host code.', 401)
        return fn(*args, **kwargs)
    return view


# Host sign-in tries: 30 a minute per address (per server process), like the other kit stacks.
_tries: dict[str, list[float]] = {}
_tries_lock = threading.Lock()


def _throttle(key: str, limit: int = 30, window: float = 60.0) -> None:
    now = time.monotonic()
    with _tries_lock:
        recent = [t for t in _tries.get(key, []) if now - t < window]
        if len(recent) >= limit:
            raise KitError('too_many', 'Too many tries. Please wait a minute and try again.', 429)
        recent.append(now)
        _tries[key] = recent


# ---- Public ------------------------------------------------------------------------------------------------------------

@bp.get('/kit/health')
def health():
    return jsonify(ok=True, mode=kit.mode(), theme=kit.theme()['key'], useCase=kit.use_case()['key'], version=kit.catalog()['version'])


@bp.get('/kit/config')
def config():
    theme = kit.theme()
    photo = str(theme.get('photo') or '')
    photo_url = photo if photo.startswith(('http://', 'https://')) else f"{origin()}/{photo.lstrip('/')}"
    return jsonify({
        'mode': kit.mode(),
        'appName': kit.app_name(),
        'theme': {**theme, 'photoUrl': photo_url},
        'useCase': kit.use_case(),
        # my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
        'brand': {'name': theme['name'], 'logo': theme.get('logo'), 'colors': theme['colors']} if theme['key'] == 'my-brand' else None,
        'conference': {'domain': kit.domain()},
        'hostCodeHint': kit.host_code() if kit.mode() == 'demo' else None,
        'timezone': kit.timezone(),
        # { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
        'payments': kit.payments(),
    })


@bp.get('/kit/slots')
def slots():
    return jsonify(service.slots(request.args.get('date', '')))


@bp.get('/kit/sessions')
def sessions():
    return jsonify(service.sessions())


@bp.post('/kit/bookings')
def create_booking():
    return jsonify(service.create_booking(_body())), 201


@bp.get('/kit/bookings/<string:booking_id>')
def booking(booking_id):
    return jsonify(service.get_booking(booking_id, _booking_token()))


@bp.post('/kit/bookings/<string:booking_id>/checkin')
def checkin(booking_id):
    return jsonify(service.checkin(booking_id, _booking_token()))


@bp.post('/kit/bookings/<string:booking_id>/join')
def join(booking_id):
    return jsonify(service.join(booking_id, _booking_token()))


@bp.post('/kit/bookings/<string:booking_id>/pay')
def pay(booking_id):
    return jsonify(service.pay(booking_id, _booking_token(), _body().get('returnUrl'), origin()))


@bp.get('/kit/products')
def products():
    return jsonify(service.products(origin()))


@bp.post('/kit/orders')
def create_order():
    return jsonify(service.create_order(_body(), origin())), 201


@bp.get('/kit/orders/<string:order_id>')
def order(order_id):
    return jsonify(service.get_order(order_id, request.headers.get('X-Order-Token') or None))


# ---- Host --------------------------------------------------------------------------------------------------------------

@bp.post('/kit/host/login')
def host_login():
    _throttle(request.remote_addr or '')
    code = service.text_of(_body().get('code'))
    if not service.host_allowed(code, None):
        raise KitError('host_auth', 'That host code is not right.', 401)
    res = jsonify(ok=True)
    # httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    # (also behind a proxy when KIT_PUBLIC_URL is https).
    secure = request.is_secure or kit.public_url().startswith('https://')
    res.set_cookie(COOKIE, service.host_cookie_value(), max_age=COOKIE_MAX_AGE, path='/', secure=secure, httponly=True, samesite='Lax')
    return res


@bp.post('/kit/host/logout')
def host_logout():
    res = jsonify(ok=True)
    res.delete_cookie(COOKIE, path='/', samesite='Lax')
    return res


@bp.get('/kit/host/overview')
@host_only
def host_overview():
    return jsonify(service.overview())


@bp.post('/kit/host/sessions')
@host_only
def host_sessions():
    return jsonify(service.create_session(_body())), 201


@bp.post('/kit/host/bookings/<string:booking_id>/admit')
@host_only
def host_admit(booking_id):
    return jsonify(service.admit(booking_id))


@bp.post('/kit/host/sessions/<string:session_id>/join')
@host_only
def host_join(session_id):
    return jsonify(service.host_join(session_id, _body().get('name')))


@bp.post('/kit/host/sessions/<string:session_id>/observe')
@host_only
def host_observe(session_id):
    return jsonify(service.host_observe(session_id, _body().get('name')))


@bp.get('/kit/host/contacts')
@host_only
def host_contacts():
    return jsonify(service.host_contacts())


@bp.get('/kit/host/recordings')
@host_only
def host_recordings():
    return jsonify(service.host_recordings())


@bp.post('/kit/host/webhook-test')
@host_only
def host_webhook_test():
    # This server's own listening address (PORT in Docker, else the port the request came in on), never the Host the
    # browser sent: a proxy or Docker's port mapping would point elsewhere.
    port = os.environ.get('PORT') or request.environ.get('SERVER_PORT') or '5050'
    scheme = 'https' if request.environ.get('wsgi.url_scheme') == 'https' else 'http'
    return jsonify(service.webhook_test(f'{scheme}://127.0.0.1:{port}/api/webhooks/meethour'))


@bp.get('/kit/host/conference')
@host_only
def host_conference():
    c = kit.catalog()['conference']
    return jsonify(settings=look.settings(), toolbar=c['toolbar'], configOptions=c['configOptions'], mode=kit.mode())


@bp.post('/kit/host/conference')
@host_only
def host_conference_save():
    return jsonify(settings=look.save_host_choice(_body()))


@bp.post('/kit/host/conference/reset')
@host_only
def host_conference_reset():
    return jsonify(settings=look.reset_host_choice())


# ---- Webhooks ----------------------------------------------------------------------------------------------------------

@bp.post('/webhooks/meethour')
def meethour_webhook():
    """Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
    (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored."""
    return jsonify(service.receive_webhook(request.get_data(), request.headers.get('X-Signature')))


@bp.post('/webhooks/stripe')
def stripe_webhook():
    """Stripe (Developers › Webhooks, event checkout.session.completed): Stripe-Signature (t=..., v1=HMAC-SHA256 of
    "t.raw body" with STRIPE_WEBHOOK_SECRET) is checked before anything changes; a bad one answers 400."""
    return jsonify(service.receive_stripe_webhook(request.get_data(), request.headers.get('Stripe-Signature')))
