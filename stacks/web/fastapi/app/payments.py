"""
Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back, and check the
Stripe-Signature of webhooks. Uses the kit owner's own Stripe account (STRIPE_SECRET_KEY; test keys work). Without a key
the kit uses test payments instead (app/service.py), and nothing here is called.
API reference: https://docs.stripe.com/api/checkout/sessions
"""
import hashlib
import hmac
import time
from urllib.parse import quote

from . import httpclient
from . import kitconfig as kit
from .errors import KitError

API = 'https://api.stripe.com/v1'
# Webhook timestamps older (or newer) than this many seconds are refused.
TOLERANCE = 300


def _call(method: str, path: str, form: list | None = None) -> dict:
    try:
        # Stripe takes form-encoded bodies (key[sub]=value); httpx encodes a dict that way.
        res = httpclient.client().request(method, f'{API}{path}', data=dict(form) if form else None, headers={
            'Authorization': f'Bearer {kit.stripe_secret()}', 'Accept': 'application/json',
        })
    except httpclient.ERRORS:
        raise KitError('payment_unavailable', 'Stripe could not be reached. Please try again.', 503)
    try:
        data = res.json()
    except ValueError:
        data = None
    if not 200 <= res.status_code < 300 or not isinstance(data, dict):
        error = data.get('error') if isinstance(data, dict) and isinstance(data.get('error'), dict) else {}
        message = error.get('message') if isinstance(error.get('message'), str) else f'Stripe answered HTTP {res.status_code}'
        raise KitError('payment_failed', message, 502)
    return data


def create_checkout(*, reference: str, metadata_key: str, name: str, unit_amount: int, currency: str, quantity: int,
                    email: str, return_url: str) -> dict:
    """A Checkout Session for one line item (POST /v1/checkout/sessions, form-encoded): { id, url }."""
    form = [
        ('mode', 'payment'),
        ('line_items[0][price_data][currency]', currency.lower()),
        ('line_items[0][price_data][unit_amount]', str(unit_amount)),
        ('line_items[0][price_data][product_data][name]', name[:250]),
        ('line_items[0][quantity]', str(quantity)),
    ]
    if email:
        form.append(('customer_email', email))  # only when the person gave one: Stripe refuses an empty one
    form += [
        ('client_reference_id', reference),
        (f'metadata[{metadata_key}]', reference),
        ('success_url', return_url),
        ('cancel_url', return_url),
    ]
    data = _call('POST', '/checkout/sessions', form)
    if not isinstance(data.get('id'), str) or not isinstance(data.get('url'), str):
        raise KitError('payment_failed', 'Stripe did not return a payment page.', 502)
    return {'id': data['id'], 'url': data['url']}


def checkout_session(session_id: str) -> dict:
    """A Checkout Session (payment_status "paid" once the money is taken)."""
    return _call('GET', f"/checkout/sessions/{quote(session_id, safe='')}")


def verify_signature(raw_body: bytes, header: str | None, secret: str, now: float | None = None) -> bool:
    """
    Stripe-Signature: "t=<unix>,v1=<hex>[,v1=...]". v1 = hex HMAC-SHA256 of "<t>.<raw body>" with the webhook's signing
    secret, compared in constant time; t must be within TOLERANCE seconds of now. No secret: never valid.
    """
    if not secret or not header or not header.strip() or not header.isascii():
        return False
    stamp, signatures = None, []
    for part in header.split(','):
        key, _, value = part.strip().partition('=')
        if key == 't' and value.isdigit():
            stamp = int(value)
        elif key == 'v1' and value:
            signatures.append(value.strip().lower())
    if stamp is None or not signatures or abs((time.time() if now is None else now) - stamp) > TOLERANCE:
        return False
    expected = hmac.new(secret.encode('utf-8'), str(stamp).encode() + b'.' + raw_body, hashlib.sha256).hexdigest()
    return any([hmac.compare_digest(expected, s) for s in signatures])


def signature_header(raw_body: bytes, secret: str, stamp: int | None = None) -> str:
    """The header Stripe would send for a body (tests, and trying the receiver by hand)."""
    t = int(time.time()) if stamp is None else stamp
    return f"t={t},v1={hmac.new(secret.encode('utf-8'), str(t).encode() + b'.' + raw_body, hashlib.sha256).hexdigest()}"
