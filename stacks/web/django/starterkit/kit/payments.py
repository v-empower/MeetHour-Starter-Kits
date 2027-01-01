"""
Payments for paid bookings and product orders (contract › Use case features › Payments). STRIPE_SECRET_KEY set:
Stripe Checkout on the kit owner's own Stripe account (plain HTTPS, no Stripe SDK needed). Empty: test payments, where
the Pay button marks it paid at once and nothing is charged.
"""
import hashlib
import hmac
import math
import re
import time
from urllib.parse import quote

import requests

from . import kitconfig as kit
from .errors import PaymentError

USER_AGENT = 'meethour-starter-kit-django/1.1'
SIGNATURE_TOLERANCE = 300  # seconds
_CURRENCY = re.compile(r'^[A-Za-z]{3}$')


def secret_key() -> str:
    return kit.env('STRIPE_SECRET_KEY')


def webhook_secret() -> str:
    return kit.env('STRIPE_WEBHOOK_SECRET')


def stripe_api() -> str:
    return (kit.env('STRIPE_API_BASE') or 'https://api.stripe.com').rstrip('/')


def provider() -> str:
    return 'stripe' if secret_key() else 'test'


def payment() -> dict | None:
    """The use case's payment settings ({ mode: "booking", price, currency, label } or { mode: "products" }), or None."""
    p = kit.use_case().get('payment')
    return p if isinstance(p, dict) and p.get('mode') in ('booking', 'products') else None


def currency() -> str:
    """KIT_CURRENCY over the use case's currency (or its first product's), upper case."""
    p = payment() or {}
    own = kit.env('KIT_CURRENCY')
    if _CURRENCY.match(own):
        return own.upper()
    first = _rows()[0].get('currency') if p.get('mode') == 'products' and _rows() else None
    return str(p.get('currency') or first or 'USD').upper()


def booking_price() -> tuple[int, str]:
    """The price of a paid booking in minor units and its currency: KIT_PRICE / KIT_CURRENCY over the use case."""
    p = payment() or {}
    try:
        own = float(kit.env('KIT_PRICE') or 0)
    except ValueError:
        own = 0
    price = math.floor(own + 0.5) if own > 0 else int(p.get('price') or 0)
    return price, currency()


def _rows() -> list:
    """kit.config.json "products" (when it lists any) replaces the use case's list."""
    own = kit.kit_config().get('products')
    rows = own if isinstance(own, list) and own else (kit.use_case().get('products') or [])
    return [r for r in rows if isinstance(r, dict)]


def products(origin: str = '') -> list[dict]:
    """The products of use cases that sell (kit.config.json "products" replaces the use case's list), API shape."""
    p = payment()
    if not p or p['mode'] != 'products':
        return []
    out = []
    for r in _rows():
        if not r.get('id') or not r.get('name'):
            continue
        try:
            price = math.floor(float(r.get('price') or 0) + 0.5)
        except (TypeError, ValueError):
            continue
        if price <= 0:
            continue
        # A photo in the kit (themes/..., public/) as an absolute URL, so the mobile apps can load it too.
        image = str(r.get('image') or '')
        if image and not re.match(r'^https?://', image):
            image = f"{origin}/{image.lstrip('/')}"
        out.append({
            'id': str(r['id']), 'name': str(r['name']), 'description': str(r.get('description') or ''), 'price': price,
            'currency': str(r.get('currency') or currency()).upper(), 'imageUrl': image,
        })
    return out


def config(origin: str = '') -> dict | None:
    """GET /api/kit/config › payments: { provider, mode, price, currency, label }, or None when nothing is sold."""
    p = payment()
    if not p:
        return None
    if p['mode'] == 'booking':
        price, code = booking_price()
        return {'provider': provider(), 'mode': 'booking', 'price': price, 'currency': code, 'label': p.get('label')}
    return {'provider': provider(), 'mode': 'products', 'price': None, 'currency': currency(), 'label': p.get('label')}


# ---- Stripe ----------------------------------------------------------------------------------------------------------

def _stripe(method: str, path: str, form: list | None = None) -> dict:
    try:
        res = requests.request(method, f'{stripe_api()}{path}', data=form, timeout=(8, 20), headers={
            'Authorization': f'Bearer {secret_key()}', 'Accept': 'application/json', 'User-Agent': USER_AGENT,
        })
    except requests.RequestException:
        raise PaymentError('Stripe could not be reached. Please try again.', 503)
    try:
        data = res.json()
    except ValueError:
        data = None
    if not 200 <= res.status_code < 300 or not isinstance(data, dict):
        error = data.get('error') if isinstance(data, dict) and isinstance(data.get('error'), dict) else {}
        raise PaymentError(str(error.get('message') or f'Stripe answered HTTP {res.status_code}'))
    return data


def create_checkout(*, name: str, unit_amount: int, quantity: int, currency: str, email: str, reference: str,
                    metadata_key: str, success_url: str, cancel_url: str) -> dict:
    """A Stripe Checkout Session (POST /v1/checkout/sessions, form-encoded): { id, url }."""
    form = [
        ('mode', 'payment'),
        ('line_items[0][price_data][currency]', currency.lower()),
        ('line_items[0][price_data][unit_amount]', str(unit_amount)),
        ('line_items[0][price_data][product_data][name]', name),
        ('line_items[0][quantity]', str(quantity)),
    ]
    if email:
        form.append(('customer_email', email))
    form += [
        ('client_reference_id', reference),
        (f'metadata[{metadata_key}]', reference),
        ('success_url', success_url),
        ('cancel_url', cancel_url),
    ]
    data = _stripe('POST', '/v1/checkout/sessions', form)
    if not data.get('id') or not data.get('url'):
        raise PaymentError('Stripe gave no checkout page.')
    return {'id': str(data['id']), 'url': str(data['url'])}


def checkout_paid(session_id: str) -> bool:
    """Without webhooks (local development): ask Stripe whether the Checkout Session is paid."""
    data = _stripe('GET', f"/v1/checkout/sessions/{quote(session_id, safe='')}")
    return data.get('payment_status') == 'paid'


def verify_signature(raw_body: bytes, header: str | None, secret: str, now: float | None = None) -> bool:
    """Stripe-Signature: t=<unix>,v1=<hex>; v1 = HMAC-SHA256 of "<t>.<raw body>", constant-time, t within 300 s."""
    if not header or not secret or not header.isascii():
        return False
    stamp, signatures = None, []
    for part in header.split(','):
        key, _, value = part.strip().partition('=')
        if key == 't' and stamp is None:
            stamp = value
        elif key == 'v1':
            signatures.append(value.strip().lower())
    if not stamp or not stamp.isdigit() or not signatures:
        return False
    if abs((time.time() if now is None else now) - int(stamp)) > SIGNATURE_TOLERANCE:
        return False
    expected = hmac.new(secret.encode('utf-8'), stamp.encode() + b'.' + raw_body, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, s) for s in signatures)


def sign(raw_body: bytes, secret: str, stamp: int) -> str:
    """A Stripe-Signature header for a body (tests, local tools)."""
    v1 = hmac.new(secret.encode('utf-8'), str(stamp).encode() + b'.' + raw_body, hashlib.sha256).hexdigest()
    return f't={stamp},v1={v1}'
