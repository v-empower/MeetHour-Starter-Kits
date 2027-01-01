"""
The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments and orders, the
host dashboard, the silent observer and webhooks. The views in starterkit/kit/api.py call these functions; nothing here
knows about HTTP requests.
"""
import hashlib
import hmac
import json
import logging
import re
import secrets
from urllib.parse import quote

import requests
from django.db import transaction

from . import conference as look
from . import kitconfig as kit
from . import meethour as mh
from . import payments as pay
from . import timeutil
from .errors import KitError, MeetHourError, PaymentError
from .models import Booking, Order, Session, Setting, WebhookEvent

log = logging.getLogger(__name__)

SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka']
EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
# The silent observer's read-only toolbar (contract › Silent observer).
GHOST_TOOLBAR = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality']


# ---- Helpers -----------------------------------------------------------------------------------------------------------

def new_id(prefix: str) -> str:
    return f'{prefix}_{secrets.token_urlsafe(6)}'


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def _same(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode('utf-8'), b.encode('utf-8'))


def text_of(value) -> str:
    """A request value as text (numbers too); anything else is empty."""
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return ''


def _num(value) -> float:
    if isinstance(value, bool):
        return 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _session(session_id: str) -> Session | None:
    return Session.objects.filter(id=session_id).first()


def _payment_fields(paid: bool = False) -> dict:
    """A new booking's payment: unpaid with the price for paid-booking use cases, else none."""
    p = pay.payment()
    if p and p['mode'] == 'booking':
        price, currency = pay.booking_price()
        return {'payment_status': 'paid' if paid else 'unpaid', 'amount': price, 'currency': currency,
                'paid_at': timeutil.now() if paid else None}
    return {'payment_status': 'none', 'amount': None, 'currency': None}


# ---- Sample data -------------------------------------------------------------------------------------------------------

def ensure_seeded() -> None:
    """Sample data for demo mode (and the first run of group / webinar kits), relative to now."""
    if Setting.read('seeded'):
        return
    with transaction.atomic():
        if Setting.read('seeded'):
            return
        u = kit.use_case()
        t = kit.theme()
        kind = kit.session_kind()
        now = timeutil.now_ms()

        def start(minutes: int) -> str:
            return timeutil.iso(-(-(now + minutes * 60_000) // 300_000) * 300_000)

        def mk(title: str, minutes: int) -> Session:
            return Session.objects.create(
                id=new_id('s'), title=title, kind=kind, starts_at=start(minutes), duration_min=u['session']['durationMin'],
                capacity=u['session']['capacity'], status='scheduled', created_at=timeutil.iso(now))

        def book(s: Session, name: str, status: str) -> None:
            # Sample people of paid use cases have paid already.
            Booking.objects.create(
                id=new_id('b'), session=s, name=name, email=f"{name.split(' ')[0].lower()}@example.com", notes='', status=status,
                created_at=timeutil.iso(now), updated_at=timeutil.iso(now), token_hash=sha256(secrets.token_urlsafe(24)),
                **_payment_fields(paid=True))

        if kit.mode() == 'demo':
            if kind in ('group', 'webinar'):
                title = (t['texts'].get('title') or '') or u['shortName']
                sessions = [mk(title, 5), mk(title, 24 * 60), mk(title, 3 * 24 * 60)]
                for name in SAMPLE_NAMES[:3]:
                    book(sessions[0], name, 'booked')
            else:
                visit = mk(u['shortName'], 0)
                later = mk(u['shortName'], 26 * 60)
                book(visit, SAMPLE_NAMES[0], 'waiting' if u['admit'] else 'booked')
                book(later, SAMPLE_NAMES[1], 'booked')
        Setting.write('seeded', timeutil.iso(now))


# ---- Public endpoints --------------------------------------------------------------------------------------------------

def _valid_date(date: str) -> bool:
    m = re.match(r'^(\d{4})-(\d{2})-(\d{2})$', date)
    if not m:
        return False
    try:
        timeutil.zoned(date, 12, 0, 'UTC')
        return True
    except ValueError:
        return False


def slots(date: str) -> dict:
    """Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only."""
    if not _valid_date(date):
        raise KitError('invalid_date', 'Use a date like 2026-12-30.', 422)
    ensure_seeded()
    u = kit.use_case()
    tz = kit.timezone()
    duration = max(5, int(u['session']['durationMin']))
    weekend = timeutil.local(timeutil.zoned(date, 12, 0, tz), tz).weekday() >= 5
    taken = set(
        Booking.objects.filter(session__kind='slot').exclude(status='cancelled').values_list('session__starts_at', flat=True)
    )
    now = timeutil.now_ms()
    out = []
    if not weekend:
        minutes = 9 * 60
        while minutes + duration <= 17 * 60:
            at = timeutil.zoned(date, minutes // 60, minutes % 60, tz)
            if at > now:
                out.append({'startsAt': timeutil.iso(at), 'available': timeutil.iso(at) not in taken})
            minutes += duration
    return {'date': date, 'timezone': tz, 'slots': out}


def sessions() -> dict:
    """Upcoming and live classes / webinars, soonest first."""
    ensure_seeded()
    now = timeutil.now_ms()
    rows = Session.objects.filter(kind__in=['group', 'webinar']).exclude(status='ended').order_by('starts_at')
    return {'sessions': [s.to_public() for s in rows if s.ends_at_ms() > now]}


def create_booking(data: dict) -> dict:
    ensure_seeded()
    u = kit.use_case()
    kind = kit.session_kind()
    name = text_of(data.get('name')).strip()[:60]
    email = text_of(data.get('email')).strip().lower()
    if not name:
        raise KitError('invalid', 'Please enter your name.', 422)
    if (kind != 'queue' or email) and not EMAIL.match(email):
        raise KitError('invalid', 'Please enter a valid e-mail address.', 422)
    guest_token = secrets.token_urlsafe(32)

    with transaction.atomic():
        now = timeutil.now_ms()
        if kind == 'slot':
            ms = timeutil.parse(data.get('startsAt'))
            starts_at = '' if ms is None else timeutil.iso(ms)
            if not starts_at or ms < now or not _slot_offered(starts_at):
                raise KitError('invalid_slot', 'Please pick one of the free times.', 422)
            clash = Booking.objects.filter(session__kind='slot', session__starts_at=starts_at).exclude(status='cancelled').exists()
            if clash:
                raise KitError('taken', 'Someone just booked this time. Please pick another.', 409)
            session = Session.objects.create(
                id=new_id('s'), title=u['shortName'], kind=kind, starts_at=starts_at, duration_min=u['session']['durationMin'],
                capacity=1, status='scheduled', created_at=timeutil.iso(now))
        elif kind == 'queue':
            session = Session.objects.create(
                id=new_id('s'), title=u['shortName'], kind=kind, starts_at=timeutil.iso(now), duration_min=u['session']['durationMin'],
                capacity=1, status='scheduled', created_at=timeutil.iso(now))
        else:
            session = Session.objects.filter(id=text_of(data.get('sessionId')), kind=kind).first()
            if not session or session.ends_at_ms() < now:
                raise KitError('not_found', 'This session is not available any more.', 404)
            if session.active_bookings().count() >= session.capacity:
                raise KitError('full', u['copy']['book'].get('full') or 'This session is full.', 409)
        booking = Booking.objects.create(
            id=new_id('b'), session=session, name=name, email=email, notes=text_of(data.get('notes')).strip()[:500],
            status='waiting' if kind == 'queue' else 'booked', created_at=timeutil.iso(now), updated_at=timeutil.iso(now),
            token_hash=sha256(guest_token), **_payment_fields())

    if kit.mode() == 'live':
        if kind == 'webinar':
            _ensure_meeting(session.id)
            meeting_id = _session(session.id).meeting_id
            if meeting_id and email:
                try:
                    mh.add_registrant(meeting_id, name, email)
                except MeetHourError:
                    pass  # Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
        elif kind in ('slot', 'queue'):
            _ensure_meeting(session.id)

    return {'booking': booking.to_public(), 'session': _session(session.id).to_public(), 'guestToken': guest_token}


def _slot_offered(starts_at: str) -> bool:
    local = timeutil.local(timeutil.ms(starts_at), kit.timezone()).strftime('%Y-%m-%d')
    return any(s['startsAt'] == starts_at for s in slots(local)['slots'])


def _guest_booking(booking_id: str, token: str | None) -> Booking:
    b = Booking.objects.select_related('session').filter(id=booking_id).first()
    if not b or not token or not _same(b.token_hash, sha256(token)):
        raise KitError('not_found', 'This booking was not found.', 404)
    return b


def _refresh_payment(item) -> None:
    """Something unpaid with a Stripe Checkout Session: ask Stripe (development without webhooks)."""
    unpaid = item.payment_status == 'unpaid' if isinstance(item, Booking) else item.status == 'unpaid'
    if not unpaid or not item.checkout_session_id or pay.provider() != 'stripe':
        return
    try:
        if pay.checkout_paid(item.checkout_session_id):
            _mark_paid(item)
    except PaymentError as e:
        log.warning('Stripe: %s', e.message)


def _mark_paid(item) -> None:
    now = timeutil.now()
    if isinstance(item, Booking):
        Booking.objects.filter(id=item.id).update(payment_status='paid', paid_at=now, updated_at=now)
        item.payment_status, item.paid_at, item.updated_at = 'paid', now, now
    else:
        Order.objects.filter(id=item.id).update(status='paid', paid_at=now)
        item.status, item.paid_at = 'paid', now


def get_booking(booking_id: str, token: str | None) -> dict:
    b = _guest_booking(booking_id, token)
    _refresh_payment(b)
    return {'booking': b.to_public(), 'session': b.session.to_public()}


def checkin(booking_id: str, token: str | None) -> dict:
    b = _guest_booking(booking_id, token)
    if b.status == 'booked':
        b.status, b.updated_at = 'waiting', timeutil.now()
        b.save(update_fields=['status', 'updated_at'])
    return {'booking': b.to_public()}


def join(booking_id: str, token: str | None) -> dict:
    b = _guest_booking(booking_id, token)
    s = b.session
    u = kit.use_case()
    now = timeutil.now_ms()
    if b.status == 'cancelled':
        raise KitError('cancelled', 'This booking was cancelled.', 409)
    if b.payment_status == 'unpaid':
        _refresh_payment(b)
        if b.payment_status == 'unpaid':
            raise KitError('payment_required', (u['copy'].get('pay') or {}).get('required') or 'Please pay to join.', 402)
    if u['admit'] and b.status not in ('admitted', 'joined'):
        raise KitError('not_admitted', 'Please wait to be let in.', 409)
    if not u['admit'] and kit.mode() == 'live':
        if now < s.starts_at_ms() - kit.join_early_minutes() * 60_000:
            raise KitError('too_early', 'It is too early to join.', 409, {'startsAt': s.starts_at})
        if now > s.ends_at_ms():
            raise KitError('ended', 'This session has ended.', 409)
    answer = _meeting_join(s.id, role='guest', name=b.name, email=b.email, user_id=f'guest-{b.id}')
    Booking.objects.filter(id=b.id).update(status='joined', updated_at=timeutil.now())
    return {'join': answer}


def _ensure_meeting(session_id: str) -> None:
    """Create the Meet Hour meeting for a session when it has none yet (live mode)."""
    s = _session(session_id)
    if s.meeting_id:
        return
    passcode = re.sub(r'[^A-Za-z0-9]', 'x', secrets.token_urlsafe(6))[:8]
    if s.kind == 'webinar':
        created = mh.schedule_webinar(s.title, s.starts_at_ms(), s.duration_min)
    else:
        created = mh.schedule_meeting(s.title, s.starts_at_ms(), s.duration_min, passcode, look.settings()['meetingOptions'],
                                      ghost_owner=bool(kit.use_case().get('observer')))
    Session.objects.filter(id=session_id).update(meeting_id=created['meetingId'], passcode=created['passcode'] or passcode)


def _meeting_join(session_id: str, *, role: str, name: str, email: str | None, user_id: str) -> dict:
    """The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. role is
    host, guest or observer (the silent observer: the read-only ghost toolbar)."""
    conf = look.settings()
    observer = role == 'observer'
    if observer:
        conf = {**conf, 'toolbar': list(GHOST_TOOLBAR)}
    ui = look.ui_config(conf)
    config = look.config_for(conf)
    base = {
        'domain': kit.domain(), 'displayName': name, 'role': role,
        'scriptUrl': f'{kit.api_base()}/libs/{kit.sdk_release()}/external_api.min.js', 'apiBase': kit.api_base(),
        'conference': look.for_join(conf),
    }
    if kit.mode() == 'demo':
        s = _session(session_id)
        valid = bool(s.meeting_id and s.demo_expires_at and (timeutil.parse(s.demo_expires_at) or 0) > timeutil.now_ms() + 30_000)
        # The demo token has no ghost mode: the observer joins as a guest everyone can see.
        demo_role = 'host' if role == 'host' else 'guest'
        demo_name = f'{name} (observer)' if observer else name
        try:
            t = mh.demo_token(demo_role, demo_name, s.meeting_id if valid else None, False, conf['meetingOptions'], ui, conf['config'])
        except MeetHourError as e:
            if e.code != 'unknown_meeting':
                raise
            t = mh.demo_token(demo_role, demo_name, None, False, conf['meetingOptions'], ui, conf['config'])
        Session.objects.filter(id=session_id).update(meeting_id=t['meeting_id'], passcode=t['passcode'], demo_expires_at=t['expires_at'])
        domain = t['domain'] or kit.domain()
        answer = {
            **base, 'domain': domain, 'meetingId': t['meeting_id'], 'jwt': t['jwt'],
            'passcode': t['passcode'], 'apiKey': t['api_key'] or '', 'demo': True, 'expiresAt': t['expires_at'],
            'joinUrl': mh.join_url(domain, t['meeting_id'], t['passcode'], t['jwt']),
        }
        if observer:
            answer['observerVisible'] = True
        return answer

    _ensure_meeting(session_id)
    s = _session(session_id)
    # The observer: a moderator token for the account's own e-mail, which Meet Hour hides (meeting scheduled with ghost_owner).
    host = role in ('host', 'observer')
    if observer:
        email = kit.username()
    if s.kind == 'webinar':
        jwt = mh.webinar_token(s.meeting_id, host, name, email, user_id)
    else:
        jwt = mh.join_token(s.meeting_id, user_id, name, email, host, ui, config)
    answer = {
        **base, 'meetingId': s.meeting_id, 'jwt': jwt, 'passcode': s.passcode or '', 'apiKey': kit.api_key(), 'demo': False,
        'expiresAt': timeutil.iso(s.ends_at_ms()), 'joinUrl': mh.join_url(kit.domain(), s.meeting_id, s.passcode or '', jwt),
    }
    if observer:
        answer['observerVisible'] = False
    return answer


# ---- Payments and orders -----------------------------------------------------------------------------------------------

def _return_url(given, origin: str, fallback: str) -> str:
    """Where Stripe sends the buyer back: returnUrl when it is on the kit's own address (KIT_PUBLIC_URL), else the kit's
    own page."""
    if isinstance(given, str) and origin and (given == origin or given.startswith(origin + '/') or given.startswith(origin + '?')):
        return given
    return fallback


def pay_booking(booking_id: str, token: str | None, data: dict, origin: str) -> dict:
    """Pay a booking: Stripe Checkout (checkoutUrl), or paid at once with test payments. Already paid: no new checkout."""
    b = _guest_booking(booking_id, token)
    p = pay.payment()
    if not p or p['mode'] != 'booking' or b.payment_status not in ('unpaid', 'paid'):
        raise KitError('no_payment', 'This booking has nothing to pay.', 409)
    if b.payment_status == 'paid':
        return {'booking': b.to_public()}
    if pay.provider() == 'test':
        _mark_paid(b)
        return {'booking': b.to_public()}
    # Back to the waiting room (the guest's own link) unless the app asked for its own page on this kit.
    page = f"{origin}/visit/{b.id}/waiting?t={quote(token or '', safe='')}"
    label = p.get('label') or kit.use_case()['shortName']
    checkout = pay.create_checkout(
        name=f'{label}: {b.session.title}'[:120], unit_amount=b.amount or 0, quantity=1, currency=b.currency or pay.currency(),
        email=b.email, reference=b.id, metadata_key='booking_id',
        success_url=_return_url(data.get('returnUrl'), origin, f'{page}&paid=1'), cancel_url=_return_url(data.get('returnUrl'), origin, page))
    Booking.objects.filter(id=b.id).update(checkout_session_id=checkout['id'])
    return {'booking': b.to_public(), 'checkoutUrl': checkout['url']}


def products(origin: str) -> dict:
    return {'products': pay.products(origin)}


def create_order(data: dict, origin: str) -> dict:
    product = next((p for p in pay.products(origin) if p['id'] == text_of(data.get('productId'))), None)
    if not product:
        raise KitError('not_found', 'This product is not available.', 404)
    quantity = max(1, min(10, int(_num(data.get('quantity')) or 1)))
    name = text_of(data.get('name')).strip()[:60]
    email = text_of(data.get('email')).strip().lower()
    if not name:
        raise KitError('invalid', 'Please enter your name.', 422)
    if not EMAIL.match(email):
        raise KitError('invalid', 'Please enter a valid e-mail address.', 422)
    order_token = secrets.token_urlsafe(32)
    order = Order.objects.create(
        id=new_id('o'), product_id=product['id'], product_name=product['name'], quantity=quantity,
        amount=product['price'] * quantity, currency=product['currency'], buyer_name=name, buyer_email=email, status='unpaid',
        created_at=timeutil.now(), paid_at=None, token_hash=sha256(order_token))
    if pay.provider() == 'test':
        _mark_paid(order)
        return {'order': order.to_public(), 'orderToken': order_token}
    checkout = pay.create_checkout(
        name=product['name'], unit_amount=product['price'], quantity=quantity, currency=product['currency'], email=email,
        reference=order.id, metadata_key='order_id', success_url=_return_url(data.get('returnUrl'), origin, f'{origin}/?order={order.id}&paid=1'),
        cancel_url=_return_url(data.get('returnUrl'), origin, f'{origin}/'))
    Order.objects.filter(id=order.id).update(checkout_session_id=checkout['id'])
    return {'order': order.to_public(), 'orderToken': order_token, 'checkoutUrl': checkout['url']}


def get_order(order_id: str, token: str | None) -> dict:
    o = Order.objects.filter(id=order_id).first()
    if not o or not token or not _same(o.token_hash, sha256(token)):
        raise KitError('not_found', 'This order was not found.', 404)
    _refresh_payment(o)
    return {'order': o.to_public()}


def receive_stripe(raw: bytes, signature: str | None) -> dict:
    """Stripe webhook: checkout.session.completed with payment_status "paid" marks the booking or order paid."""
    if not pay.verify_signature(raw, signature, pay.webhook_secret()):
        raise KitError('bad_signature', 'The Stripe signature does not match.', 400)
    try:
        event = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise KitError('invalid', 'The webhook body is not JSON.', 400)
    obj = ((event.get('data') or {}).get('object') or {}) if isinstance(event, dict) else {}
    if isinstance(event, dict) and event.get('type') == 'checkout.session.completed' and isinstance(obj, dict) \
            and obj.get('payment_status') == 'paid':
        metadata = obj.get('metadata') if isinstance(obj.get('metadata'), dict) else {}
        if metadata.get('booking_id'):
            b = Booking.objects.filter(id=text_of(metadata['booking_id'])).first()
            if b and b.payment_status != 'paid':
                _mark_paid(b)
        if metadata.get('order_id'):
            o = Order.objects.filter(id=text_of(metadata['order_id'])).first()
            if o and o.status != 'paid':
                _mark_paid(o)
    return {'received': True}


# ---- Host --------------------------------------------------------------------------------------------------------------

def host_cookie_value() -> str:
    return sha256(f'{kit.host_code()}:meethour-kit-host')


def host_allowed(code: str | None, cookie: str | None) -> bool:
    """The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody."""
    host_code = kit.host_code()
    if not host_code:
        return False
    return (code is not None and _same(host_code, code)) or (cookie is not None and _same(host_cookie_value(), cookie))


def overview() -> dict:
    ensure_seeded()
    now = timeutil.now_ms()
    waiting = [
        {'booking': b.to_public(), 'session': b.session.to_public()}
        for b in Booking.objects.filter(status='waiting').select_related('session').order_by('created_at')
        if b.session.ends_at_ms() > now - 60 * 60_000
    ]
    upcoming = []
    for s in Session.objects.exclude(status='ended').order_by('starts_at'):
        if s.ends_at_ms() <= now:
            continue
        upcoming.append({'session': s.to_public(), 'bookings': [b.to_public() for b in s.active_bookings().order_by('created_at')]})
        if len(upcoming) == 20:
            break
    events = [e.to_public() for e in WebhookEvent.objects.order_by('-seq')[:20]]
    orders = [o.to_public() for o in Order.objects.order_by('-created_at', '-id')[:20]]
    return {'waiting': waiting, 'upcoming': upcoming, 'events': events, 'orders': orders, 'mode': kit.mode()}


def create_session(data: dict) -> dict:
    kind = kit.session_kind()
    u = kit.use_case()
    if kind not in ('group', 'webinar'):
        raise KitError('invalid', 'This kit books sessions from free times instead.', 422)
    title = text_of(data.get('title')).strip()[:120]
    ms = timeutil.parse(data.get('startsAt'))
    duration_min = int(max(5, min(480, _num(data.get('durationMin')) or u['session']['durationMin'])))
    capacity = int(max(1, min(10000, _num(data.get('capacity')) or u['session']['capacity'])))
    if not title or ms is None or ms < timeutil.now_ms() - 60_000:
        raise KitError('invalid', 'Enter a title and a start time in the future.', 422)
    session = Session.objects.create(
        id=new_id('s'), title=title, kind=kind, starts_at=timeutil.iso(ms), duration_min=duration_min, capacity=capacity,
        status='scheduled', created_at=timeutil.now())
    if kit.mode() == 'live':
        _ensure_meeting(session.id)
    return {'session': _session(session.id).to_public()}


def admit(booking_id: str) -> dict:
    b = Booking.objects.filter(id=booking_id).first()
    if not b:
        raise KitError('not_found', 'This booking was not found.', 404)
    b.status, b.updated_at = 'admitted', timeutil.now()
    b.save(update_fields=['status', 'updated_at'])
    return {'booking': b.to_public()}


def host_join(session_id: str, name=None) -> dict:
    s = _session(session_id)
    if not s:
        raise KitError('not_found', 'This session was not found.', 404)
    display = (text_of(name) or kit.use_case()['hostLabel'])[:60]
    answer = _meeting_join(s.id, role='host', name=display, email=None, user_id='host')
    Session.objects.filter(id=s.id).update(status='live')
    return {'join': answer}


def observe(session_id: str, name=None) -> dict:
    """The silent observer (quality review): watches a call without being shown (Meet Hour Ghost mode)."""
    if not kit.use_case().get('observer'):
        raise KitError('not_found', 'This kit has no silent observer.', 404)
    s = _session(session_id)
    if not s:
        raise KitError('not_found', 'This session was not found.', 404)
    display = (text_of(name).strip() or 'Quality reviewer')[:60]
    return {'join': _meeting_join(s.id, role='observer', name=display, email=None, user_id='observer')}


def host_contacts() -> dict:
    if kit.mode() == 'demo':
        return {'contacts': [{'id': f'demo-{i + 1}', 'name': n, 'email': f"{n.split(' ')[0].lower()}@example.com"} for i, n in enumerate(SAMPLE_NAMES)]}
    return {'contacts': mh.contacts()}


def host_recordings() -> dict:
    return {'recordings': [] if kit.mode() == 'demo' else mh.recordings()}


# ---- Webhooks ----------------------------------------------------------------------------------------------------------

def _scalar(value) -> str | None:
    if isinstance(value, bool):
        return 'true' if value else 'false'
    if isinstance(value, (str, int, float)):
        return str(value)
    return None


def receive_webhook(raw: bytes, signature: str | None) -> dict:
    """Record a webhook from Meet Hour after checking its signature."""
    if not mh.verify_signature(raw, signature, kit.webhook_secret()):
        raise KitError('bad_signature', 'The webhook signature does not match.', 401)
    try:
        body = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise KitError('invalid', 'The webhook body is not JSON.', 422)
    body = body if isinstance(body, dict) else {}
    data = body.get('data')
    found = None
    if isinstance(data, dict):
        found = data.get('meeting_id') if data.get('meeting_id') is not None else data.get('room')
    meeting_id = _scalar(found) or ''
    event_id = _scalar(body.get('event_id')) or new_id('e')
    event_type = _scalar(body.get('event_type')) or 'unknown'
    with transaction.atomic():
        WebhookEvent.objects.create(event_id=event_id[:128], type=event_type[:64], meeting_id=meeting_id[:128],
                                    received_at=timeutil.now(), verified=True, data=data)
        keep = list(WebhookEvent.objects.order_by('-seq').values_list('seq', flat=True)[200:201])
        if keep:
            WebhookEvent.objects.filter(seq__lte=keep[0]).delete()
        if event_type == 'join_meeting' and meeting_id:
            Session.objects.filter(meeting_id=meeting_id).update(status='live')
    return {'ok': True}


def webhook_test(receiver_url: str) -> dict:
    """A signed sample event, sent to this kit's own receiver (its listening address), so the host sees the webhook path
    work. When the server cannot reach itself (a proxy or firewall in between), the same signed body is checked in-process."""
    body = json.dumps({
        'event_type': 'test', 'event_id': new_id('e'), 'timestamp': timeutil.now_ms() // 1000,
        'data': {'meeting_id': 'TEST', 'message': 'Webhook test from the kit'},
    }, separators=(',', ':')).encode('utf-8')
    signature = mh.sign(body, kit.webhook_secret())
    failed = KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502)
    try:
        res = requests.post(receiver_url, data=body, timeout=(3, 10),
                            headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Signature': signature})
        if not 200 <= res.status_code < 300:
            raise failed
    except requests.RequestException:
        try:
            receive_webhook(body, signature)
        except KitError:
            raise failed
    event = WebhookEvent.objects.order_by('-seq').first()
    return {'event': event.to_public() if event else None}
