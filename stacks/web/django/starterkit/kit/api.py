"""
The kit API (contract/kit-api.md) and the webhook receivers. Every answer is JSON and never cached; the logic is in
starterkit/kit/service.py.

CSRF: these are JSON endpoints for the kit's pages, the mobile apps (X-Host-Code, X-Booking-Token) and Meet Hour /
Stripe (signed webhooks), so they take no CSRF token. The host cookie stays safe without one: it is SameSite=Lax (other
sites cannot send it with a POST) and a cookie-signed change must also come from the kit's own origin when the browser
says where it comes from (Origin).
"""
import json
import logging
from functools import wraps
from urllib.parse import urlsplit

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt

from . import conference as look
from . import kitconfig as kit
from . import payments as pay
from . import service
from .errors import KitError, MeetHourError, PaymentError

log = logging.getLogger(__name__)

COOKIE = 'kit_host'
COOKIE_MAX_AGE = 12 * 60 * 60


def _json(data: dict, status: int = 200) -> JsonResponse:
    res = JsonResponse(data, status=status, json_dumps_params={'ensure_ascii': False})
    res['Cache-Control'] = 'no-store'
    return res


def _not_found() -> JsonResponse:
    return _json({'error': 'not_found', 'message': 'No such kit API route.'}, 404)


def _meethour_error(e: MeetHourError) -> JsonResponse:
    if kit.mode() == 'demo':
        return _json({'error': 'demo_unavailable', 'message': e.message, 'code': e.code}, 503)
    if e.status == 403 and str(e.code) == '1181':
        # Live mode, a Meet Hour plan feature missing (HTTP 403, code 1181).
        plan = str(kit.use_case().get('plan') or 'developer')
        return _json({'error': 'plan_required', 'plan': plan, 'message': f'This needs the Meet Hour {plan.capitalize()} plan.'}, 402)
    log.warning('Meet Hour: %s (status %s, code %s)', e.message, e.status, e.code)
    return _json({'error': 'meethour', 'message': e.message, 'code': e.code}, 502)


def _same_origin(request) -> bool:
    """A browser's Origin (sent with every POST) must be the kit's own address; no Origin = not a browser page."""
    origin = request.headers.get('Origin')
    if not origin:
        return True
    allowed = {request.get_host().lower()}
    if kit.public_url():
        allowed.add(urlsplit(kit.public_url()).netloc.lower())
    return urlsplit(origin).netloc.lower() in allowed


def _require_host(request) -> None:
    if service.host_allowed(request.headers.get('X-Host-Code'), None):
        return
    if service.host_allowed(None, request.COOKIES.get(COOKIE)):
        if request.method not in ('GET', 'HEAD') and not _same_origin(request):
            raise KitError('host_auth', 'Sign in with the host code.', 401)
        return
    raise KitError('host_auth', 'Sign in with the host code.', 401)


def endpoint(*methods: str, host: bool = False):
    """A kit API view: the methods it answers (others: the JSON 404), host sign-in, errors as { error, message }."""
    def decorate(fn):
        @csrf_exempt
        @wraps(fn)
        def view(request, *args, **kwargs):
            try:
                if host:
                    _require_host(request)
                if request.method not in methods:
                    return _not_found()
                return fn(request, *args, **kwargs)
            except KitError as e:
                return _json({'error': e.code, 'message': e.message, **e.extra}, e.status)
            except MeetHourError as e:
                return _meethour_error(e)
            except PaymentError as e:
                return _json({'error': 'payment_provider', 'message': e.message}, 502)
            except Exception:
                log.exception('Kit API error')
                return _json({'error': 'server', 'message': 'Something went wrong. Please try again.'}, 500)
        return view
    return decorate


def _body(request) -> dict:
    """The JSON body as a dict; anything that is not a JSON object counts as {}."""
    try:
        data = json.loads(request.body or b'{}')
    except (ValueError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _booking_token(request) -> str | None:
    return request.headers.get('X-Booking-Token') or request.GET.get('token') or None


# ---- Public ------------------------------------------------------------------------------------------------------------

@endpoint('GET')
def health(request):
    return _json({'ok': True, 'mode': kit.mode(), 'theme': kit.theme()['key'], 'useCase': kit.use_case()['key'], 'version': kit.catalog()['version']})


@endpoint('GET')
def config(request):
    theme = kit.theme()
    photo = str(theme.get('photo') or '')
    photo_url = photo if photo.startswith(('http://', 'https://')) else f"{kit.origin(request)}/{photo.lstrip('/')}"
    return _json({
        'mode': kit.mode(),
        'appName': kit.app_name(),
        'theme': {**theme, 'photoUrl': photo_url},
        'useCase': kit.use_case(),
        # my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
        'brand': {'name': theme['name'], 'logo': theme.get('logo'), 'colors': theme['colors']} if theme['key'] == 'my-brand' else None,
        'conference': {'domain': kit.domain()},
        'hostCodeHint': kit.host_code() if kit.mode() == 'demo' else None,
        'timezone': kit.timezone(),
        'payments': pay.config(kit.origin(request)),
    })


@endpoint('GET')
def slots(request):
    return _json(service.slots(request.GET.get('date', '')))


@endpoint('GET')
def sessions(request):
    return _json(service.sessions())


@endpoint('POST')
def bookings(request):
    return _json(service.create_booking(_body(request)), 201)


@endpoint('GET')
def booking(request, booking_id):
    return _json(service.get_booking(booking_id, _booking_token(request)))


@endpoint('POST')
def checkin(request, booking_id):
    return _json(service.checkin(booking_id, _booking_token(request)))


@endpoint('POST')
def join(request, booking_id):
    return _json(service.join(booking_id, _booking_token(request)))


@endpoint('POST')
def pay_booking(request, booking_id):
    return _json(service.pay_booking(booking_id, _booking_token(request), _body(request), kit.origin(request)))


@endpoint('GET')
def products(request):
    return _json(service.products(kit.origin(request)))


@endpoint('POST')
def orders(request):
    return _json(service.create_order(_body(request), kit.origin(request)), 201)


@endpoint('GET')
def order(request, order_id):
    return _json(service.get_order(order_id, request.headers.get('X-Order-Token') or request.GET.get('order_token') or None))


# ---- Host --------------------------------------------------------------------------------------------------------------

@endpoint('POST')
def host_login(request):
    code = service.text_of(_body(request).get('code'))
    if not service.host_allowed(code, None):
        raise KitError('host_auth', 'That host code is not right.', 401)
    res = _json({'ok': True})
    # httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    # (also behind a proxy when KIT_PUBLIC_URL is https).
    secure = request.is_secure() or kit.public_url().startswith('https://')
    res.set_cookie(COOKIE, service.host_cookie_value(), max_age=COOKIE_MAX_AGE, path='/', secure=secure, httponly=True, samesite='Lax')
    return res


@endpoint('POST')
def host_logout(request):
    res = _json({'ok': True})
    res.delete_cookie(COOKIE, path='/', samesite='Lax')
    return res


@endpoint('GET', host=True)
def host_overview(request):
    return _json(service.overview())


@endpoint('POST', host=True)
def host_sessions(request):
    return _json(service.create_session(_body(request)), 201)


@endpoint('POST', host=True)
def host_admit(request, booking_id):
    return _json(service.admit(booking_id))


@endpoint('POST', host=True)
def host_join(request, session_id):
    return _json(service.host_join(session_id, _body(request).get('name')))


@endpoint('POST', host=True)
def host_observe(request, session_id):
    return _json(service.observe(session_id, _body(request).get('name')))


@endpoint('GET', host=True)
def host_contacts(request):
    return _json(service.host_contacts())


@endpoint('GET', host=True)
def host_recordings(request):
    return _json(service.host_recordings())


@endpoint('POST', host=True)
def host_webhook_test(request):
    # This server's own listening address (the port it listens on, not the one a proxy or Docker maps, and never the
    # Host header, which the browser sends).
    port = request.META.get('SERVER_PORT') or '8000'
    scheme = 'https' if request.META.get('wsgi.url_scheme') == 'https' else 'http'
    return _json(service.webhook_test(f'{scheme}://127.0.0.1:{port}/api/webhooks/meethour'))


@endpoint('GET', 'POST', host=True)
def host_conference(request):
    if request.method == 'POST':
        return _json({'settings': look.save_host_choice(_body(request))})
    c = kit.catalog()['conference']
    return _json({'settings': look.settings(), 'toolbar': c['toolbar'], 'configOptions': c['configOptions'], 'mode': kit.mode()})


@endpoint('POST', host=True)
def host_conference_reset(request):
    return _json({'settings': look.reset_host_choice()})


@endpoint(host=True)
def host_not_found(request, rest=''):
    return _not_found()


@endpoint()
def not_found(request, rest=''):
    return _not_found()


# ---- Webhooks ----------------------------------------------------------------------------------------------------------

@endpoint('POST')
def meethour_webhook(request):
    """Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
    (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored."""
    return _json(service.receive_webhook(request.body, request.headers.get('X-Signature')))


@endpoint('POST')
def stripe_webhook(request):
    """Stripe webhooks (checkout.session.completed): Stripe-Signature is checked before anything is changed."""
    return _json(service.receive_stripe(request.body, request.headers.get('Stripe-Signature')))
