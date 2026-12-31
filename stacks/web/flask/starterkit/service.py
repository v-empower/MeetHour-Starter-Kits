"""
The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments (paid bookings,
products and orders), the silent observer, the host dashboard and webhooks. The routes in starterkit/api.py call these
functions; nothing here knows about HTTP requests.
"""
import hashlib
import hmac
import json
import logging
import math
import re
import secrets

import requests

from . import conference as look
from . import kitconfig as kit
from . import meethour as mh
from . import payments as stripe
from . import store
from . import timeutil
from .errors import KitError, MeetHourError

log = logging.getLogger(__name__)

SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka']
EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')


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
        n = float(value)
    except (TypeError, ValueError):
        return 0.0
    return n if math.isfinite(n) else 0.0


def _sample_email(name: str) -> str:
    return f"{name.split(' ')[0].lower()}@example.com"


# ---- What browsers and apps see (contract › Objects) ------------------------------------------------------------------

def _session(session_id: str) -> dict | None:
    return store.one('SELECT * FROM sessions WHERE id = ?', session_id)


def _ends_at_ms(s: dict) -> int:
    return timeutil.ms(s['starts_at']) + s['duration_min'] * 60_000


def _active_count(session_id: str) -> int:
    return store.one("SELECT COUNT(*) AS n FROM bookings WHERE session_id = ? AND status != 'cancelled'", session_id)['n']


def session_public(s: dict) -> dict:
    status = 'ended' if s['status'] == 'scheduled' and _ends_at_ms(s) < timeutil.now_ms() else s['status']
    return {
        'id': s['id'], 'title': s['title'], 'kind': s['kind'], 'startsAt': s['starts_at'], 'durationMin': s['duration_min'],
        'capacity': s['capacity'], 'seatsLeft': max(0, s['capacity'] - _active_count(s['id'])), 'status': status,
        'hasMeeting': bool(s['meeting_id']),
    }


def booking_public(b: dict) -> dict:
    paid = b['payment_status'] not in ('none', None, '')
    return {
        'id': b['id'], 'sessionId': b['session_id'], 'name': b['name'], 'email': b['email'], 'notes': b['notes'] or '',
        'status': b['status'], 'paymentStatus': b['payment_status'] or 'none',
        'amount': int(b['amount'] or 0) if paid else None, 'currency': b['currency'] if paid else None,
        'createdAt': b['created_at'], 'updatedAt': b['updated_at'],
    }


def order_public(o: dict) -> dict:
    return {
        'id': o['id'], 'productId': o['product_id'], 'productName': o['product_name'], 'quantity': o['quantity'],
        'amount': o['amount'], 'currency': o['currency'], 'buyerName': o['buyer_name'], 'buyerEmail': o['buyer_email'],
        'status': o['status'], 'createdAt': o['created_at'], 'paidAt': o['paid_at'],
    }


def event_public(e: dict) -> dict:
    return {
        'id': e['event_id'], 'type': e['type'], 'meetingId': e['meeting_id'], 'receivedAt': e['received_at'],
        'verified': bool(e['verified']), 'data': None if e['data'] is None else json.loads(e['data']),
    }


def _new_session(title: str, kind: str, starts_at: str, duration_min: int, capacity: int) -> dict:
    s = {'id': new_id('s'), 'title': title, 'kind': kind, 'starts_at': starts_at, 'duration_min': int(duration_min),
         'capacity': int(capacity), 'status': 'scheduled', 'created_at': timeutil.now()}
    store.insert('sessions', s)
    return _session(s['id'])


# ---- Sample data -------------------------------------------------------------------------------------------------------

def ensure_seeded() -> None:
    """Sample data for demo mode, relative to now (once per database)."""
    if store.setting('seeded'):
        return
    with store.write():
        if store.setting('seeded'):
            return
        u = kit.use_case()
        t = kit.theme()
        kind = kit.session_kind()
        now = timeutil.now_ms()

        def start(minutes: int) -> str:
            return timeutil.iso(-(-(now + minutes * 60_000) // 300_000) * 300_000)  # the next 5 minutes

        def mk(title: str, minutes: int) -> dict:
            return _new_session(title, kind, start(minutes), u['session']['durationMin'], u['session']['capacity'])

        # Sample bookings of paid use cases are paid already.
        p = kit.payment() if kit.paid_bookings() else None

        def book(s: dict, name: str, status: str) -> None:
            store.insert('bookings', {
                'id': new_id('b'), 'session_id': s['id'], 'name': name, 'email': _sample_email(name), 'notes': '', 'status': status,
                'created_at': timeutil.iso(now), 'updated_at': timeutil.iso(now), 'token_hash': sha256(secrets.token_urlsafe(24)),
                'payment_status': 'paid' if p else 'none', 'amount': p['price'] if p else None, 'currency': p['currency'] if p else None,
                'paid_at': timeutil.iso(now) if p else None,
            })

        if kit.mode() == 'demo':
            if kind in ('group', 'webinar'):
                title = t['texts'].get('title') or u['shortName']
                sessions = [mk(title, 5), mk(title, 24 * 60), mk(title, 3 * 24 * 60)]
                for name in SAMPLE_NAMES[:3]:
                    book(sessions[0], name, 'booked')
            else:
                visit, later = mk(u['shortName'], 0), mk(u['shortName'], 26 * 60)
                book(visit, SAMPLE_NAMES[0], 'waiting' if u['admit'] else 'booked')
                book(later, SAMPLE_NAMES[1], 'booked')
            # Two paid sample orders for the host's Orders tab (live shopping, fundraising).
            for i, product in enumerate(kit.products()[:2]):
                name = SAMPLE_NAMES[3 + i]
                at = timeutil.iso(now - (2 - i) * 60_000)
                store.insert('orders', {
                    'id': new_id('o'), 'product_id': product['id'], 'product_name': product['name'], 'quantity': 1,
                    'amount': product['price'], 'currency': product['currency'], 'buyer_name': name, 'buyer_email': _sample_email(name),
                    'status': 'paid', 'created_at': at, 'paid_at': at, 'token_hash': sha256(secrets.token_urlsafe(24)),
                })
        store.set_setting('seeded', timeutil.iso(now))


# ---- Public endpoints --------------------------------------------------------------------------------------------------

def _valid_date(date: str) -> bool:
    if not re.match(r'^\d{4}-\d{2}-\d{2}$', date):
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
    taken = {r['starts_at'] for r in store.rows(
        "SELECT s.starts_at FROM sessions s JOIN bookings b ON b.session_id = s.id WHERE s.kind = 'slot' AND b.status != 'cancelled'")}
    now = timeutil.now_ms()
    out = []
    minutes = 9 * 60
    while not weekend and minutes + duration <= 17 * 60:
        at = timeutil.zoned(date, minutes // 60, minutes % 60, tz)
        if at > now:
            out.append({'startsAt': timeutil.iso(at), 'available': timeutil.iso(at) not in taken})
        minutes += duration
    return {'date': date, 'timezone': tz, 'slots': out}


def sessions() -> dict:
    """Upcoming and live classes / webinars, soonest first."""
    ensure_seeded()
    now = timeutil.now_ms()
    found = store.rows("SELECT * FROM sessions WHERE kind IN ('group', 'webinar') AND status != 'ended' ORDER BY starts_at")
    return {'sessions': [session_public(s) for s in found if _ends_at_ms(s) > now]}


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
    # Paid use cases: the booking holds its place unpaid; joining needs it paid (contract › Payments).
    p = kit.payment() if kit.paid_bookings() else None

    with store.write():
        now = timeutil.now_ms()
        if kind == 'slot':
            ms = timeutil.parse(data.get('startsAt'))
            starts_at = '' if ms is None else timeutil.iso(ms)
            if not starts_at or ms < now or not _slot_offered(starts_at):
                raise KitError('invalid_slot', 'Please pick one of the free times.', 422)
            clash = store.one("SELECT 1 FROM sessions s JOIN bookings b ON b.session_id = s.id "
                              "WHERE s.kind = 'slot' AND s.starts_at = ? AND b.status != 'cancelled'", starts_at)
            if clash:
                raise KitError('taken', 'Someone just booked this time. Please pick another.', 409)
            session = _new_session(u['shortName'], kind, starts_at, u['session']['durationMin'], 1)
        elif kind == 'queue':
            session = _new_session(u['shortName'], kind, timeutil.iso(now), u['session']['durationMin'], 1)
        else:
            session = store.one('SELECT * FROM sessions WHERE id = ? AND kind = ?', text_of(data.get('sessionId')), kind)
            if not session or _ends_at_ms(session) < now:
                raise KitError('not_found', 'This session is not available any more.', 404)
            if _active_count(session['id']) >= session['capacity']:
                raise KitError('full', u['copy']['book'].get('full') or 'This session is full.', 409)
        booking_id = new_id('b')
        store.insert('bookings', {
            'id': booking_id, 'session_id': session['id'], 'name': name, 'email': email,
            'notes': text_of(data.get('notes')).strip()[:500], 'status': 'waiting' if kind == 'queue' else 'booked',
            'created_at': timeutil.iso(now), 'updated_at': timeutil.iso(now), 'token_hash': sha256(guest_token),
            'payment_status': 'unpaid' if p else 'none', 'amount': p['price'] if p else None, 'currency': p['currency'] if p else None,
        })

    # Live mode: the Meet Hour meeting is scheduled at once (the host dashboard shows "Scheduled on Meet Hour").
    if kit.mode() == 'live':
        if kind == 'webinar':
            _ensure_meeting(session['id'])
            meeting_id = _session(session['id'])['meeting_id']
            if meeting_id and email:
                try:
                    mh.add_registrant(meeting_id, name, email)
                except MeetHourError:
                    pass  # Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
        elif kind in ('slot', 'queue'):
            _ensure_meeting(session['id'])

    booking = store.one('SELECT * FROM bookings WHERE id = ?', booking_id)
    return {'booking': booking_public(booking), 'session': session_public(_session(session['id'])), 'guestToken': guest_token}


def _slot_offered(starts_at: str) -> bool:
    local = timeutil.local(timeutil.ms(starts_at), kit.timezone()).strftime('%Y-%m-%d')
    return any(s['startsAt'] == starts_at for s in slots(local)['slots'])


def _guest_booking(booking_id: str, token: str | None) -> dict:
    b = store.one('SELECT * FROM bookings WHERE id = ?', booking_id)
    if not b or not token or not _same(b['token_hash'], sha256(token)):
        raise KitError('not_found', 'This booking was not found.', 404)
    return b


def get_booking(booking_id: str, token: str | None) -> dict:
    b = _sync_booking_payment(_guest_booking(booking_id, token))
    return {'booking': booking_public(b), 'session': session_public(_session(b['session_id']))}


def checkin(booking_id: str, token: str | None) -> dict:
    b = _guest_booking(booking_id, token)
    if b['status'] == 'booked':
        store.update('bookings', b['id'], {'status': 'waiting', 'updated_at': timeutil.now()})
    return {'booking': booking_public(store.one('SELECT * FROM bookings WHERE id = ?', b['id']))}


def join(booking_id: str, token: str | None) -> dict:
    b = _guest_booking(booking_id, token)
    s = _session(b['session_id'])
    u = kit.use_case()
    now = timeutil.now_ms()
    if b['status'] == 'cancelled':
        raise KitError('cancelled', 'This booking was cancelled.', 409)
    b = _sync_booking_payment(b)
    if b['payment_status'] == 'unpaid':
        raise KitError('payment_required', (u['copy'].get('pay') or {}).get('required') or 'Please pay to join.', 402)
    if u['admit'] and b['status'] not in ('admitted', 'joined'):
        raise KitError('not_admitted', 'Please wait to be let in.', 409)
    if not u['admit'] and kit.mode() == 'live':
        if now < timeutil.ms(s['starts_at']) - kit.join_early_minutes() * 60_000:
            raise KitError('too_early', 'It is too early to join.', 409, {'startsAt': s['starts_at']})
        if now > _ends_at_ms(s):
            raise KitError('ended', 'This session has ended.', 409)
    # Id and role come from the booking, never from the request body.
    answer = _meeting_join(s['id'], 'guest', b['name'], b['email'], f"guest-{b['id']}")
    store.update('bookings', b['id'], {'status': 'joined', 'updated_at': timeutil.now()})
    return {'join': answer}


def _ensure_meeting(session_id: str) -> None:
    """Create the Meet Hour meeting for a session when it has none yet (live mode)."""
    s = _session(session_id)
    if s['meeting_id']:
        return
    passcode = re.sub(r'[^A-Za-z0-9]', 'x', secrets.token_urlsafe(6))[:8]
    if s['kind'] == 'webinar':
        created = mh.schedule_webinar(s['title'], timeutil.ms(s['starts_at']), s['duration_min'])
    else:
        created = mh.schedule_meeting(s['title'], timeutil.ms(s['starts_at']), s['duration_min'], passcode,
                                      look.settings()['meetingOptions'], ghost_owner=_observer_use_case())
    store.update('sessions', session_id, {'meeting_id': created['meetingId'], 'passcode': created['passcode'] or passcode})


def _observer_use_case() -> bool:
    return bool(kit.use_case().get('observer'))


def _meeting_join(session_id: str, role: str, name: str, email: str | None, user_id: str) -> dict:
    """
    The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles: host
    (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the owner's own e-mail
    on a ghost_owner meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
    """
    observer = role == 'observer'
    conf = look.for_observer() if observer else look.settings()
    ui = look.ui_config(conf)
    config = look.config_for(conf)
    conference = look.for_join(conf)
    if observer:
        # In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for them),
        # and in the mobile apps no invite, recording or live streaming.
        conference['config'] = {**conf['config'], 'startWithAudioMuted': True, 'startWithVideoMuted': True}
        conference['featureFlags'] = {**conference['featureFlags'], 'invite.enabled': False, 'recording.enabled': False,
                                      'live-streaming.enabled': False}
        if kit.mode() == 'demo':
            name = f'{name} (observer)'
    base = {
        'domain': kit.domain(), 'displayName': name, 'role': role,
        'scriptUrl': f'{kit.api_base()}/libs/{kit.sdk_release()}/external_api.min.js', 'apiBase': kit.api_base(),
        'conference': conference,
    }
    if kit.mode() == 'demo':
        # The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
        demo_role = 'host' if role == 'host' else 'guest'
        s = _session(session_id)
        valid = bool(s['meeting_id'] and s['demo_expires_at']
                     and (timeutil.parse(s['demo_expires_at']) or 0) > timeutil.now_ms() + 30_000)
        try:
            t = mh.demo_token(demo_role, name, s['meeting_id'] if valid else None, False, conf['meetingOptions'], ui, conf['config'])
        except MeetHourError as e:
            if e.reason != 'unknown_meeting':
                raise
            t = mh.demo_token(demo_role, name, None, False, conf['meetingOptions'], ui, conf['config'])
        store.update('sessions', session_id, {'meeting_id': t['meeting_id'], 'passcode': t['passcode'], 'demo_expires_at': t['expires_at']})
        # The meeting runs on the conference the demo service issued the token for.
        domain = t['domain'] or kit.domain()
        answer = {
            **base, 'domain': domain, 'meetingId': t['meeting_id'], 'jwt': t['jwt'], 'passcode': t['passcode'],
            'apiKey': t['api_key'] or '', 'demo': True, 'expiresAt': t['expires_at'],
            'joinUrl': mh.join_url(domain, t['meeting_id'], t['passcode'], t['jwt']),
        }
        if observer:
            answer['observerVisible'] = True
        return answer

    _ensure_meeting(session_id)
    s = _session(session_id)
    if observer:
        jwt = mh.observer_token(s['meeting_id'], name, ui, config)
    elif s['kind'] == 'webinar':
        jwt = mh.webinar_token(s['meeting_id'], role == 'host', name, email, user_id)
    else:
        jwt = mh.join_token(s['meeting_id'], user_id, name, email, role == 'host', ui, config)
    answer = {
        **base, 'meetingId': s['meeting_id'], 'jwt': jwt, 'passcode': s['passcode'] or '', 'apiKey': kit.api_key(),
        'demo': False, 'expiresAt': timeutil.iso(_ends_at_ms(s)),
        'joinUrl': mh.join_url(kit.domain(), s['meeting_id'], s['passcode'] or '', jwt),
    }
    if observer:
        answer['observerVisible'] = False
    return answer


# ---- Payments (contract › Use case features › Payments) ----------------------------------------------------------

def pay(booking_id: str, token: str | None, return_url, origin: str) -> dict:
    """
    Pay for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest opens
    (checkoutUrl). Already paid: the booking as it is, no new checkout.
    """
    b = _guest_booking(booking_id, token)
    if b['payment_status'] in ('none', None, ''):
        raise KitError('no_payment', 'This booking needs no payment.', 409)
    b = _sync_booking_payment(b)
    if b['payment_status'] == 'paid':
        return {'booking': booking_public(b)}
    if kit.payment_provider() == 'test':
        _mark_booking_paid(b['id'])
        return {'booking': booking_public(store.one('SELECT * FROM bookings WHERE id = ?', b['id']))}
    label = str((kit.payment() or {}).get('label') or '')
    title = _session(b['session_id'])['title']
    checkout = stripe.create_checkout(
        reference=b['id'], metadata_key='booking_id', name=f'{label}: {title}' if label else title,
        unit_amount=int(b['amount'] or 0), currency=str(b['currency']), quantity=1, email=b['email'],
        return_url=_return_url(return_url, origin, f"/visit/{b['id']}/waiting"))
    store.update('bookings', b['id'], {'checkout_id': checkout['id'], 'updated_at': timeutil.now()})
    return {'booking': booking_public(b), 'checkoutUrl': checkout['url']}


def products(origin: str) -> dict:
    """GET /api/kit/products: the products for sale (use cases with payment.mode "products", else none)."""
    base = origin.rstrip('/')
    return {'products': [{**p, 'imageUrl': base + p['imageUrl'] if p['imageUrl'].startswith('/') else p['imageUrl']}
                         for p in kit.products()]}


def _quantity(value) -> int | None:
    if value is None:
        return 1
    if isinstance(value, bool):
        return None
    if isinstance(value, int) or (isinstance(value, str) and re.fullmatch(r'[+-]?\d+', value.strip())):
        n = int(value)
        return n if 1 <= n <= 10 else None
    return None


def create_order(data: dict, origin: str) -> dict:
    """Buy a product (or give): amount = price × quantity; the buyer reads the order back with its orderToken."""
    product_id = text_of(data.get('productId'))
    product = next((p for p in kit.products() if product_id and p['id'] == product_id), None)
    if not product:
        raise KitError('not_found', 'This product was not found.', 404)
    quantity = _quantity(data.get('quantity'))
    if quantity is None:
        raise KitError('invalid', 'Please choose a quantity from 1 to 10.', 422)
    name = text_of(data.get('name')).strip()[:60]
    email = text_of(data.get('email')).strip().lower()
    if not name:
        raise KitError('invalid', 'Please enter your name.', 422)
    if not EMAIL.match(email):
        raise KitError('invalid', 'Please enter a valid e-mail address.', 422)
    order_token = secrets.token_urlsafe(32)
    order_id = new_id('o')
    store.insert('orders', {
        'id': order_id, 'product_id': product['id'], 'product_name': product['name'], 'quantity': quantity,
        'amount': product['price'] * quantity, 'currency': product['currency'], 'buyer_name': name, 'buyer_email': email,
        'status': 'unpaid', 'created_at': timeutil.now(), 'paid_at': None, 'token_hash': sha256(order_token),
    })
    if kit.payment_provider() == 'test':
        _mark_order_paid(order_id)
        return {'order': order_public(store.one('SELECT * FROM orders WHERE id = ?', order_id)), 'orderToken': order_token}
    checkout = stripe.create_checkout(
        reference=order_id, metadata_key='order_id', name=product['name'], unit_amount=product['price'],
        currency=product['currency'], quantity=quantity, email=email,
        return_url=_return_url(data.get('returnUrl'), origin, f'/?order={order_id}'))
    store.update('orders', order_id, {'checkout_id': checkout['id']})
    return {'order': order_public(store.one('SELECT * FROM orders WHERE id = ?', order_id)), 'orderToken': order_token,
            'checkoutUrl': checkout['url']}


def get_order(order_id: str, token: str | None) -> dict:
    o = store.one('SELECT * FROM orders WHERE id = ?', order_id)
    if not o or not token or not _same(o['token_hash'], sha256(token)):
        raise KitError('not_found', 'This order was not found.', 404)
    if o['status'] == 'unpaid' and o['checkout_id'] and kit.payment_provider() == 'stripe' and _checkout_paid(o['checkout_id']):
        _mark_order_paid(o['id'])
        o = store.one('SELECT * FROM orders WHERE id = ?', order_id)
    return {'order': order_public(o)}


def receive_stripe_webhook(raw: bytes, signature: str | None) -> dict:
    """
    POST /api/webhooks/stripe: Stripe-Signature checked first (400 and nothing changed when it is wrong); a paid
    checkout.session.completed marks its booking (metadata.booking_id) or order (metadata.order_id) paid.
    """
    if not stripe.verify_signature(raw, signature, kit.stripe_webhook_secret(), timeutil.now_ms() // 1000):
        raise KitError('bad_signature', 'The Stripe signature does not match.', 400)
    try:
        event = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise KitError('invalid', 'The webhook body is not JSON.', 400)
    event = event if isinstance(event, dict) else {}
    obj = (event.get('data') or {}).get('object') if isinstance(event.get('data'), dict) else None
    obj = obj if isinstance(obj, dict) else {}
    if event.get('type') in ('checkout.session.completed', 'checkout.session.async_payment_succeeded') and obj.get('payment_status') == 'paid':
        meta = obj.get('metadata') if isinstance(obj.get('metadata'), dict) else {}
        if isinstance(meta.get('booking_id'), str):
            _mark_booking_paid(meta['booking_id'])
        if isinstance(meta.get('order_id'), str):
            _mark_order_paid(meta['order_id'])
    return {'received': True}


def _sync_booking_payment(b: dict) -> dict:
    """Without webhooks (local development): ask Stripe whether the booking's Checkout Session is paid."""
    if b['payment_status'] == 'unpaid' and b['checkout_id'] and kit.payment_provider() == 'stripe' and _checkout_paid(b['checkout_id']):
        _mark_booking_paid(b['id'])
        return store.one('SELECT * FROM bookings WHERE id = ?', b['id'])
    return b


def _checkout_paid(checkout_id: str) -> bool:
    try:
        return stripe.checkout_session(checkout_id).get('payment_status') == 'paid'
    except KitError as e:
        log.warning('Stripe: %s', e.message)
        return False  # Stripe not reachable: still unpaid; the next look asks again.


def _mark_booking_paid(booking_id: str) -> None:
    now = timeutil.now()
    store.run("UPDATE bookings SET payment_status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND payment_status = 'unpaid'",
              now, now, booking_id)


def _mark_order_paid(order_id: str) -> None:
    store.run("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'unpaid'", timeutil.now(), order_id)


def _return_url(given, origin: str, fallback_path: str) -> str:
    """
    Where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the request
    came in on), otherwise the kit's own page for that booking or order.
    """
    base = kit.public_url() or origin.rstrip('/')
    if isinstance(given, str) and len(given) <= 2000 and (given == base or given.startswith((base + '/', base + '?'))):
        return given
    return base + fallback_path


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
    waiting = []
    for b in store.rows("SELECT * FROM bookings WHERE status = 'waiting' ORDER BY created_at"):
        s = _session(b['session_id'])
        if s and _ends_at_ms(s) > now - 60 * 60_000:
            waiting.append({'booking': booking_public(b), 'session': session_public(s)})
    upcoming = []
    for s in store.rows("SELECT * FROM sessions WHERE status != 'ended' ORDER BY starts_at"):
        if _ends_at_ms(s) <= now:
            continue
        found = store.rows("SELECT * FROM bookings WHERE session_id = ? AND status != 'cancelled' ORDER BY created_at", s['id'])
        upcoming.append({'session': session_public(s), 'bookings': [booking_public(b) for b in found]})
        if len(upcoming) == 20:
            break
    events = [event_public(e) for e in store.rows('SELECT * FROM webhook_events ORDER BY seq DESC LIMIT 20')]
    orders = [order_public(o) for o in store.rows('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 20')]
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
    session = _new_session(title, kind, timeutil.iso(ms), duration_min, capacity)
    if kit.mode() == 'live':
        _ensure_meeting(session['id'])
    return {'session': session_public(_session(session['id']))}


def admit(booking_id: str) -> dict:
    b = store.one('SELECT * FROM bookings WHERE id = ?', booking_id)
    if not b:
        raise KitError('not_found', 'This booking was not found.', 404)
    store.update('bookings', booking_id, {'status': 'admitted', 'updated_at': timeutil.now()})
    return {'booking': booking_public(store.one('SELECT * FROM bookings WHERE id = ?', booking_id))}


def host_join(session_id: str, name=None) -> dict:
    s = _session(session_id)
    if not s:
        raise KitError('not_found', 'This session was not found.', 404)
    display = (text_of(name) or kit.use_case()['hostLabel'])[:60]
    answer = _meeting_join(s['id'], 'host', display, None, 'host')
    store.update('sessions', s['id'], {'status': 'live'})
    return {'join': answer}


def host_observe(session_id: str, name=None) -> dict:
    """Observe silently (use cases with observer: true): a join with the read-only ghost toolbar."""
    if not _observer_use_case():
        raise KitError('not_found', 'This kit has no silent observer.', 404)
    s = _session(session_id)
    if not s:
        raise KitError('not_found', 'This session was not found.', 404)
    display = (text_of(name) or kit.use_case()['hostLabel'])[:48]
    return {'join': _meeting_join(s['id'], 'observer', display, kit.username(), 'observer')}


def host_contacts() -> dict:
    if kit.mode() == 'demo':
        return {'contacts': [{'id': f'demo-{i + 1}', 'name': n, 'email': _sample_email(n)} for i, n in enumerate(SAMPLE_NAMES)]}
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
    found = (data.get('meeting_id') if data.get('meeting_id') is not None else data.get('room')) if isinstance(data, dict) else None
    meeting_id = _scalar(found) or ''
    event_id = _scalar(body.get('event_id')) or new_id('e')
    event_type = _scalar(body.get('event_type')) or 'unknown'
    with store.write():
        store.insert('webhook_events', {
            'event_id': event_id[:128], 'type': event_type[:64], 'meeting_id': meeting_id[:128], 'received_at': timeutil.now(),
            'verified': 1, 'data': None if data is None else json.dumps(data, ensure_ascii=False),
        })
        keep = store.one('SELECT seq FROM webhook_events ORDER BY seq DESC LIMIT 1 OFFSET 200')
        if keep:
            store.run('DELETE FROM webhook_events WHERE seq <= ?', keep['seq'])
        if event_type == 'join_meeting' and meeting_id:
            store.run("UPDATE sessions SET status = 'live' WHERE meeting_id = ?", meeting_id)
    return {'ok': True}


def webhook_test(receiver_url: str) -> dict:
    """
    A signed sample event, sent to this kit's own receiver (its listening address), so the host sees the webhook path
    work. When the server cannot reach itself (a proxy or firewall in between), the same signed body is checked
    in-process.
    """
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
    event = store.one('SELECT * FROM webhook_events ORDER BY seq DESC LIMIT 1')
    return {'event': event_public(event) if event else None}
