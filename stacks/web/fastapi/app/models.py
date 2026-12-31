"""
The kit API's request bodies (contract/kit-api.md) as Pydantic models: the routes in app/routers/ take them, and the
API docs at /api/docs show them.

The contract is forgiving about what it is sent, so these models never refuse a body themselves: numbers count as
text, a value of the wrong kind counts as missing, unknown fields are ignored and a body that is not a JSON object
counts as {}. The rules (a name, a valid e-mail, a free slot ...) are checked in app/service.py, which answers with
the contract's own error codes.
"""
import math
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict, model_validator


def text_of(value) -> str:
    """A request value as text (numbers too); anything else is empty."""
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return ''


def number_of(value) -> float:
    """A request value as a number; anything that is not one is 0."""
    if isinstance(value, bool):
        return 0.0
    try:
        n = float(value)
    except (TypeError, ValueError):
        return 0.0
    return n if math.isfinite(n) else 0.0


def _kind(*kinds):
    """Keep a value only when it is of one of these JSON kinds (true/false is not a number here)."""
    return lambda v: v if isinstance(v, kinds) and not (isinstance(v, bool) and bool not in kinds) else None


Text = Annotated[str, BeforeValidator(text_of)]
Number = Annotated[float, BeforeValidator(number_of)]
Flag = Annotated[bool | None, BeforeValidator(_kind(bool))]
Items = Annotated[list | None, BeforeValidator(_kind(list))]
Fields = Annotated[dict | None, BeforeValidator(_kind(dict))]


class Body(BaseModel):
    model_config = ConfigDict(extra='ignore')

    @model_validator(mode='before')
    @classmethod
    def _object_only(cls, data):
        return data if isinstance(data, dict) else {}


class BookingIn(Body):
    """POST /api/kit/bookings. one_to_one: startsAt (a free slot); group / webinar: sessionId; queue: neither."""
    name: Text = ''
    email: Text = ''
    notes: Text = ''
    startsAt: Text = ''
    sessionId: Text = ''


class PayIn(Body):
    """POST /api/kit/bookings/{id}/pay. returnUrl: where Stripe sends the guest back (only an address on this kit)."""
    returnUrl: Text = ''


class OrderIn(Body):
    """POST /api/kit/orders. quantity 1-10 (default 1)."""
    productId: Text = ''
    quantity: Any = None
    name: Text = ''
    email: Text = ''
    returnUrl: Text = ''


class LoginIn(Body):
    """POST /api/kit/host/login."""
    code: Text = ''


class SessionIn(Body):
    """POST /api/kit/host/sessions (group / webinar). durationMin and capacity default to the use case's."""
    title: Text = ''
    startsAt: Text = ''
    durationMin: Number = 0
    capacity: Number = 0


class NameIn(Body):
    """POST /api/kit/host/sessions/{id}/join and /observe: the name shown in the meeting (default: the host label)."""
    name: Text = ''


class ConferenceIn(Body):
    """POST /api/kit/host/conference: the host's Meeting settings (unknown buttons and values are dropped)."""
    toolbar: Items = None
    config: Fields = None
    themeColors: Flag = None
    configSource: Text = ''
