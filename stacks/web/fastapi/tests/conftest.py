"""
Test setup: a fresh SQLite file and a clean kit environment for every test (demo mode, clinic × telehealth from
kit.config.json), FastAPI's TestClient, and fake HTTP: Meet Hour, the demo token service and Stripe answer here through
an httpx.MockTransport (app/httpclient.py), so nothing leaves the machine.
"""
import base64
import json
import os
import secrets
import time
from pathlib import Path
from urllib.parse import parse_qsl

import httpx
import pytest
from fastapi.testclient import TestClient

from app import create_app, httpclient, kitconfig, meethour, store, timeutil
from app.routers import host

FIXTURES = Path(__file__).parent / 'fixtures'
ENV_PREFIXES = ('MEETHOUR_', 'KIT_', 'STRIPE_')


# ---- Fake HTTP ---------------------------------------------------------------------------------------------------------

class FakeHttp:
    """The kit's outgoing calls end here. Routes: (method, part of the URL) → answer or function."""

    def __init__(self):
        self.calls: list[dict] = []
        self.routes: list[tuple[str, str, object]] = []
        self.client = httpx.Client(transport=httpx.MockTransport(self.handle))

    def on(self, method: str, part: str, answer):
        """answer: (status, data), or a function (call) → (status, data). Later routes win. data None: not JSON."""
        self.routes.insert(0, (method.upper(), part, answer))

    def handle(self, request: httpx.Request) -> httpx.Response:
        raw = request.content
        kind = request.headers.get('content-type', '')
        call = {
            'method': request.method, 'url': str(request.url), 'headers': request.headers, 'raw': raw,
            'json': json.loads(raw) if raw and 'json' in kind else None,
            'form': dict(parse_qsl(raw.decode())) if raw and 'x-www-form-urlencoded' in kind else None,
        }
        self.calls.append(call)
        for m, part, answer in self.routes:
            if m == call['method'] and part in call['url']:
                status, body = answer(call) if callable(answer) else answer
                return httpx.Response(status, json=body) if body is not None else httpx.Response(status, text='Not Found')
        raise httpx.ConnectError(f"No fake for {request.method} {request.url}", request=request)

    def sent(self, part: str) -> dict:
        """The last call whose URL has this part."""
        found = [c for c in self.calls if part in c['url']]
        assert found, f'nothing sent to {part}'
        return found[-1]

    def count(self, part: str) -> int:
        return len([c for c in self.calls if part in c['url']])


def jwt_for(payload: dict) -> str:
    """A JWT shaped like Meet Hour's (not signed with a real key)."""
    enc = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')  # noqa: E731
    return f"{enc({'alg': 'HS256', 'typ': 'JWT'})}.{enc(payload)}.signature"


def claims(jwt: str) -> dict:
    part = jwt.split('.')[1]
    return json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4)))


class DemoService:
    """The portal's demo token endpoint, as scripts/verify/mock-demo-token.mjs answers: a meeting per demo meeting (kept
    while valid, shared by host and guests) and a token for the role asked (host → moderator, guest → participant)."""

    def __init__(self):
        self.meetings: dict[str, int] = {}

    def __call__(self, call):
        body = call['json'] or {}
        mid = body.get('meeting_id')
        if mid and not self.meetings.get(mid, 0) > time.time() * 1000:
            return 404, {'success': False, 'reason': 'unknown_meeting', 'message': 'This demo meeting has ended.'}
        room = mid or f'KitTest{secrets.token_hex(3)}'
        expires = self.meetings.get(room) or int(time.time() * 1000) + 10 * 60_000
        self.meetings[room] = expires
        moderator = body.get('role') == 'host'
        token = jwt_for({'context': {'user': {'name': body.get('name'), 'moderator': moderator}}, 'room': room, 'moderator': moderator})
        return 200, {'success': True, 'meeting_id': room, 'passcode': '', 'jwt': token, 'domain': 'meethour.io', 'api_key': None,
                     'expires_at': timeutil.iso(expires), 'starts_at': timeutil.now()}


@pytest.fixture
def http(monkeypatch):
    fake = FakeHttp()
    monkeypatch.setattr(httpclient, 'client', lambda: fake.client)
    fake.demo = DemoService()
    fake.on('POST', 'starter-kits/demo/token', fake.demo)
    return fake


# ---- The kit -----------------------------------------------------------------------------------------------------------

@pytest.fixture(scope='session')
def app():
    return create_app(env_files=False)


@pytest.fixture(autouse=True)
def kit_env(monkeypatch, tmp_path, http):
    """Demo mode, the stack's own kit.config.json (clinic × telehealth), an empty database, no network."""
    for key in list(os.environ):
        if key.startswith(ENV_PREFIXES) or key in ('HOST_ACCESS_CODE', 'PORT'):
            monkeypatch.delenv(key)
    monkeypatch.setenv('KIT_DB_PATH', str(tmp_path / 'kit.sqlite'))
    meethour.forget_token()
    host._tries.clear()
    yield
    store.close()


@pytest.fixture
def client(app):
    # The kit's own address in the tests: http://localhost (absolute links, the Origin check).
    with TestClient(app, base_url='http://localhost') as c:
        yield c


class Kit:
    """Helpers: switch the theme / use case, live mode, a kit.config.json of the test's own, time travel."""

    def __init__(self, monkeypatch, tmp_path, http):
        self.mp, self.tmp, self.http = monkeypatch, tmp_path, http

    def use_case(self, key: str):
        self.mp.setenv('KIT_USE_CASE', key)

    def theme(self, key: str):
        self.mp.setenv('KIT_THEME', key)

    def env(self, **values):
        for k, v in values.items():
            self.mp.setenv(k, v)

    def config(self, data: dict):
        """A kit.config.json of this test's own."""
        path = self.tmp / 'kit.config.json'
        path.write_text(json.dumps(data))
        self.mp.setattr(kitconfig, 'CONFIG_PATH', path)

    def now(self, ms: int):
        self.mp.setattr(timeutil, 'now_ms', lambda: ms)

    def live(self, host_code: str = 'letmein'):
        """Live mode with a fake Meet Hour account (every call answers like Meet Hour)."""
        self.env(MEETHOUR_CLIENT_ID='cid', MEETHOUR_CLIENT_SECRET='secret', MEETHOUR_USERNAME='owner@example.com',
                 MEETHOUR_PASSWORD='pw', MEETHOUR_API_KEY='key', HOST_ACCESS_CODE=host_code)
        h = self.http
        h.on('POST', '/oauth/token', (200, {'access_token': 'at', 'expires_in': 3600}))
        h.on('POST', '/meeting/schedulemeeting', (200, {'success': True, 'data': {'meeting_id': 'MHR1', 'passcode': 'pw'}}))
        h.on('POST', '/getjwt', lambda c: (200, {'success': True, 'jwt': jwt_for({'context': {'user': {'moderator': c['json']['role'] == 'moderator'}}})}))
        h.on('POST', '/webinar/schedule', (200, {'success': True, 'room': 'WEB1'}))
        h.on('POST', '/webinar/registrants/create', (200, {'success': True}))
        h.on('POST', '/webinar/token', lambda c: (200, {'success': True, 'jwt': jwt_for({'context': {'user': {'moderator': c['json']['role'] == 'moderator'}}})}))
        h.on('POST', '/customer/contacts', (200, {'success': True, 'contacts': [{'id': 7, 'first_name': 'Ada', 'last_name': 'Lovelace', 'email': 'ada@example.com'}]}))
        h.on('POST', '/customer/videorecordinglist', (200, {'success': True, 'meeting_recordings': [
            {'recording_name': 'Visit', 'recording_date': '2026-12-30', 'duration': '00:30:00', 'meeting_id': 'MHR1'}]}))
        return host_code

    def stripe(self, paid: bool = False):
        """Stripe Checkout with a test key: sessions are created and read back here."""
        self.env(STRIPE_SECRET_KEY='sk_test_kit', STRIPE_WEBHOOK_SECRET='whsec_kit')
        self.http.on('POST', 'api.stripe.com/v1/checkout/sessions', (200, {'id': 'cs_test_1', 'url': 'https://checkout.stripe.com/c/pay/cs_test_1'}))
        self.http.on('GET', 'api.stripe.com/v1/checkout/sessions/', lambda c: (200, {'id': 'cs_test_1', 'payment_status': 'paid' if self.paid else 'unpaid'}))
        self.paid = paid


@pytest.fixture
def kit(monkeypatch, tmp_path, http):
    return Kit(monkeypatch, tmp_path, http)


# ---- Flows -------------------------------------------------------------------------------------------------------------

def first_free_slot(client) -> str:
    for d in range(1, 8):
        day = timeutil.iso(timeutil.now_ms() + d * 86_400_000)[:10]
        found = [s for s in client.get(f'/api/kit/slots?date={day}').json()['slots'] if s['available']]
        if found:
            return found[0]['startsAt']
    raise AssertionError('no free slot this week')


def book(client, **extra) -> dict:
    """A booking the use case's way (a free slot, the first session with seats, or the queue)."""
    flow = kitconfig.use_case()['flow']
    body = {'name': 'Jordan Reyes', 'email': 'jordan@example.com', **extra}
    if flow == 'one_to_one' and 'startsAt' not in body:
        body['startsAt'] = first_free_slot(client)
    if flow in ('group', 'webinar') and 'sessionId' not in body:
        body['sessionId'] = next(s for s in client.get('/api/kit/sessions').json()['sessions'] if s['seatsLeft'] > 0)['id']
    r = client.post('/api/kit/bookings', json=body)
    assert r.status_code == 201, r.json()
    return r.json()


def host_login(client, code: str = 'demo'):
    r = client.post('/api/kit/host/login', json={'code': code})
    assert r.status_code == 200, r.json()


def token(r: dict) -> dict:
    return {'X-Booking-Token': r['guestToken']}


def form_of(call: dict) -> dict:
    return call['form'] if call['form'] is not None else dict(parse_qsl((call['raw'] or b'').decode()))
