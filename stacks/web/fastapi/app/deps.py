"""
Dependencies the routers share: who is asking (the host, a guest with a booking token, a buyer with an order token) and
the kit's own address.

The host signs in with the host code: POST /api/kit/host/login sets the kit_host cookie (web), or every request sends
X-Host-Code (mobile). The host cookie needs no CSRF token: it is SameSite=Lax (other sites cannot send it with a POST),
and a cookie-signed change must also come from the kit's own origin when the browser says where it comes from (Origin).
"""
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, Header, Request

from . import kitconfig as kit
from . import service
from .errors import KitError

COOKIE = 'kit_host'
COOKIE_MAX_AGE = 12 * 60 * 60


def origin(request: Request) -> str:
    """KIT_PUBLIC_URL, else the address the request came in on (absolute links: the theme photo, Stripe's way back)."""
    return kit.public_url() or str(request.base_url).rstrip('/')


def _same_origin(request: Request) -> bool:
    """A browser's Origin (sent with every POST) must be the kit's own address; no Origin = not a browser page."""
    sent = request.headers.get('origin')
    if not sent:
        return True
    allowed = {request.headers.get('host', '').lower()}
    if kit.public_url():
        allowed.add(urlsplit(kit.public_url()).netloc.lower())
    return urlsplit(sent).netloc.lower() in allowed


def is_host(request: Request) -> bool:
    if service.host_allowed(request.headers.get('x-host-code'), None):
        return True
    if service.host_allowed(None, request.cookies.get(COOKIE)):
        return request.method in ('GET', 'HEAD') or _same_origin(request)
    return False


def require_host(request: Request) -> None:
    """Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); else 401 host_auth."""
    if not is_host(request):
        raise KitError('host_auth', 'Sign in with the host code.', 401)


def booking_token(x_booking_token: Annotated[str | None, Header()] = None, token: str | None = None) -> str | None:
    """The guest's booking token: the X-Booking-Token header (or ?token= on a link)."""
    return x_booking_token or token or None


def order_token(x_order_token: Annotated[str | None, Header()] = None) -> str | None:
    """The buyer's order token: the X-Order-Token header."""
    return x_order_token or None


KitOrigin = Annotated[str, Depends(origin)]
BookingToken = Annotated[str | None, Depends(booking_token)]
OrderToken = Annotated[str | None, Depends(order_token)]
