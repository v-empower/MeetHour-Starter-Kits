"""
The host dashboard's API under /api/kit/host (contract › Host endpoints, Meeting look and behaviour, Silent observer).
Sign-in and sign-out are open; every other route needs the host (the kit_host cookie or X-Host-Code, app/deps.py).
"""
import os
import threading
import time

from fastapi import APIRouter, Depends, Request, Response

from .. import conference as look
from .. import kitconfig as kit
from .. import service
from ..deps import COOKIE, COOKIE_MAX_AGE, require_host
from ..errors import KitError
from ..models import ConferenceIn, LoginIn, NameIn, SessionIn

auth = APIRouter(prefix='/api/kit/host', tags=['host'])
router = APIRouter(prefix='/api/kit/host', tags=['host'], dependencies=[Depends(require_host)])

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


# ---- Sign in and out ---------------------------------------------------------------------------------------------------

@auth.post('/login')
def login(request: Request, response: Response, body: LoginIn | None = None):
    _throttle(request.client.host if request.client else '')
    if not service.host_allowed((body or LoginIn()).code, None):
        raise KitError('host_auth', 'That host code is not right.', 401)
    # httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    # (also behind a proxy when KIT_PUBLIC_URL is https).
    secure = request.url.scheme == 'https' or kit.public_url().startswith('https://')
    response.set_cookie(COOKIE, service.host_cookie_value(), max_age=COOKIE_MAX_AGE, path='/', secure=secure, httponly=True, samesite='lax')
    return {'ok': True}


@auth.post('/logout')
def logout(response: Response):
    response.delete_cookie(COOKIE, path='/', samesite='lax')
    return {'ok': True}


# ---- The dashboard -----------------------------------------------------------------------------------------------------

@router.get('/overview')
def overview():
    """{ waiting, upcoming, events (latest 20), orders (latest 20), mode }"""
    return service.overview()


@router.post('/sessions', status_code=201)
def create_session(body: SessionIn | None = None):
    """A class or webinar (group / webinar flows); live mode schedules it on Meet Hour at once."""
    return service.create_session(body or SessionIn())


@router.post('/bookings/{booking_id}/admit')
def admit(booking_id: str):
    return service.admit(booking_id)


@router.post('/sessions/{session_id}/join')
def join(session_id: str, body: NameIn | None = None):
    """The host's join answer (moderator)."""
    return service.host_join(session_id, (body or NameIn()).name)


@router.post('/sessions/{session_id}/observe')
def observe(session_id: str, body: NameIn | None = None):
    """Observe silently (use cases with observer: true, else 404): the read-only ghost toolbar."""
    return service.host_observe(session_id, (body or NameIn()).name)


@router.get('/contacts')
def contacts():
    return service.host_contacts()


@router.get('/recordings')
def recordings():
    return service.host_recordings()


@router.post('/webhook-test')
def webhook_test(request: Request):
    """Signs a sample event and posts it to this kit's own receiver."""
    # This server's own listening address (PORT in Docker, else the port the request came in on), never the Host the
    # browser sent: a proxy or Docker's port mapping would point elsewhere.
    server = request.scope.get('server') or ('127.0.0.1', 8000)
    port = os.environ.get('PORT') or str(server[1] or 8000)
    scheme = 'https' if request.scope.get('scheme') == 'https' else 'http'
    return service.webhook_test(f'{scheme}://127.0.0.1:{port}/api/webhooks/meethour')


# ---- Meeting settings (Conference UI Settings + Config Settings) -------------------------------------------------------

@router.get('/conference')
def conference():
    c = kit.catalog()['conference']
    return {'settings': look.settings(), 'toolbar': c['toolbar'], 'configOptions': c['configOptions'], 'mode': kit.mode()}


@router.post('/conference')
def save_conference(body: ConferenceIn | None = None):
    return {'settings': look.save_host_choice(body or ConferenceIn())}


@router.post('/conference/reset')
def reset_conference():
    return {'settings': look.reset_host_choice()}
