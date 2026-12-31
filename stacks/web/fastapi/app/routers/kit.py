"""
The public kit API (contract/kit-api.md, 1.1) under /api/kit: what the web pages and the mobile app call before the
host signs in. JSON in and out, never cached; errors are { error, message } (app/main.py turns KitError and
MeetHourError into those). The logic is in app/service.py.

The routes are plain def functions: FastAPI runs them in its thread pool, so the SQLite and HTTPS calls they make do
not hold up other requests.
"""
from fastapi import APIRouter

from .. import kitconfig as kit
from .. import service
from ..deps import BookingToken, KitOrigin, OrderToken
from ..models import BookingIn, OrderIn, PayIn

router = APIRouter(prefix='/api/kit', tags=['kit'])


@router.get('/health')
def health():
    return {'ok': True, 'mode': kit.mode(), 'theme': kit.theme()['key'], 'useCase': kit.use_case()['key'], 'version': kit.catalog()['version']}


@router.get('/config')
def config(origin: KitOrigin):
    theme = kit.theme()
    photo = str(theme.get('photo') or '')
    photo_url = photo if photo.startswith(('http://', 'https://')) else f"{origin}/{photo.lstrip('/')}"
    return {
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
    }


@router.get('/slots')
def slots(date: str = ''):
    """Free times on a day (one_to_one flows): every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays."""
    return service.slots(date)


@router.get('/sessions')
def sessions():
    """Upcoming and live classes or webinars (group / webinar flows), soonest first."""
    return service.sessions()


@router.post('/bookings', status_code=201)
def create_booking(body: BookingIn | None = None):
    return service.create_booking(body or BookingIn())


@router.get('/bookings/{booking_id}')
def booking(booking_id: str, token: BookingToken):
    return service.get_booking(booking_id, token)


@router.post('/bookings/{booking_id}/checkin')
def checkin(booking_id: str, token: BookingToken):
    return service.checkin(booking_id, token)


@router.post('/bookings/{booking_id}/join')
def join(booking_id: str, token: BookingToken):
    """The guest's join answer, or 409 not_admitted / too_early, or 402 payment_required."""
    return service.join(booking_id, token)


@router.post('/bookings/{booking_id}/pay')
def pay(booking_id: str, token: BookingToken, origin: KitOrigin, body: PayIn | None = None):
    """Stripe: { booking, checkoutUrl }; test payments: { booking } paid at once."""
    return service.pay(booking_id, token, (body or PayIn()).returnUrl, origin)


@router.get('/products')
def products(origin: KitOrigin):
    return service.products(origin)


@router.post('/orders', status_code=201)
def create_order(origin: KitOrigin, body: OrderIn | None = None):
    return service.create_order(body or OrderIn(), origin)


@router.get('/orders/{order_id}')
def order(order_id: str, token: OrderToken):
    return service.get_order(order_id, token)
