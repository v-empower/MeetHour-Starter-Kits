"""
Every test starts in demo mode with the clinic theme and the telehealth use case, an empty database and no real HTTP:
Meet Hour and Stripe answers are faked per test (FakeHttp sits where requests sends, so the Meet Hour SDK's calls and
the kit's own are both caught).
"""
import json
import os
import tempfile
from datetime import date, timedelta
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qsl

import requests
from django.conf import settings
from django.test import TestCase, override_settings
from requests.adapters import HTTPAdapter

from .. import kitconfig, meethour, service, timeutil

PREFIXES = ('KIT_', 'MEETHOUR_', 'HOST_', 'STRIPE_')
BASE_ENV = {
    'KIT_TIMEZONE': 'UTC',
    'KIT_PUBLIC_URL': 'http://kit.test',
    'MEETHOUR_API_BASE': 'https://api.meethour.test',
    'MEETHOUR_DEMO_TOKEN_URL': 'https://api.meethour.test/api/v1.2/starter-kits/demo/token',
}
LIVE_ENV = {
    'MEETHOUR_CLIENT_ID': 'id', 'MEETHOUR_CLIENT_SECRET': 's', 'MEETHOUR_USERNAME': 'u', 'MEETHOUR_PASSWORD': 'p',
    'MEETHOUR_API_KEY': 'live-api-key', 'HOST_ACCESS_CODE': 'live-code',
}


class Sent:
    """One request the kit sent."""

    def __init__(self, request):
        self.method = request.method
        self.url = request.url
        self.headers = dict(request.headers)
        body = request.body
        self.body = body.decode('utf-8') if isinstance(body, bytes) else (body or '')

    def json(self):
        return json.loads(self.body) if self.body else None

    def form(self) -> dict:
        return dict(parse_qsl(self.body))


class FakeHttp:
    """Answers for URLs containing a part (the last added wins); anything else fails the test."""

    def __init__(self):
        self.routes: list = []
        self.sent: list[Sent] = []

    def route(self, part: str, answer) -> None:
        self.routes.insert(0, (part, answer))

    def send(self, request) -> requests.Response:
        sent = Sent(request)
        self.sent.append(sent)
        for part, answer in self.routes:
            if part in request.url:
                result = answer(sent) if callable(answer) else answer
                status, payload = result
                res = requests.Response()
                res.status_code = status
                res._content = payload if isinstance(payload, bytes) else (payload.encode() if isinstance(payload, str) else json.dumps(payload).encode())
                res.headers['Content-Type'] = 'application/json'
                res.url = request.url
                res.request = request
                res.encoding = 'utf-8'
                return res
        raise AssertionError(f'Unexpected HTTP request: {request.method} {request.url}')


class KitTestCase(TestCase):
    def setUp(self):
        super().setUp()
        env = {k: v for k, v in os.environ.items() if not k.startswith(PREFIXES)}
        env.update(BASE_ENV)
        self.env = mock.patch.dict(os.environ, env, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)
        if not Path(settings.KIT_CATALOG_PATH).is_file():
            self.skipTest('kit/catalog.json is missing: in the starter kits repository run node scripts/create-kit.mjs --in-place')
        folder = tempfile.mkdtemp(prefix='kit-test-')
        self.kit_config_path = Path(folder) / 'kit.config.json'
        settings_patch = override_settings(KIT_CONFIG_PATH=self.kit_config_path)
        settings_patch.enable()
        self.addCleanup(settings_patch.disable)
        self.write_kit_config({'theme': 'clinic', 'useCase': 'telehealth'})
        kitconfig.flush()
        meethour.forget_token()
        self.http = FakeHttp()
        patcher = mock.patch.object(HTTPAdapter, 'send', new=lambda adapter, request, **kw: self.http.send(request))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(kitconfig.flush)

    # ---- Kit settings ----------------------------------------------------------------------------------------------------

    def write_kit_config(self, config: dict) -> None:
        """Write the kit's kit.config.json (theme, useCase, brand, conference, products ...)."""
        self.kit_config_path.write_text(json.dumps(config))
        kitconfig.flush()

    def set_env(self, **values) -> None:
        os.environ.update({k: str(v) for k, v in values.items()})

    def use_case(self, key: str) -> None:
        self.set_env(KIT_USE_CASE=key)

    def theme(self, key: str) -> None:
        self.set_env(KIT_THEME=key)

    def live_mode(self) -> None:
        os.environ.update(LIVE_ENV)

    # ---- Time ------------------------------------------------------------------------------------------------------------

    def travel_to(self, ms: int) -> None:
        """Move "now" to an instant (milliseconds); every later call to timeutil.now_ms() sees it."""
        if not hasattr(self, '_clock'):
            self._clock = mock.patch.object(timeutil, 'now_ms')
            self._now = self._clock.start()
            self.addCleanup(self._clock.stop)
        self._now.return_value = ms

    # ---- HTTP ------------------------------------------------------------------------------------------------------------

    def get(self, url: str, headers: dict | None = None):
        return self.client.get(url, headers=headers or {})

    def post(self, url: str, body=None, headers: dict | None = None, raw: bytes | str | None = None):
        data = raw if raw is not None else json.dumps(body if body is not None else {})
        return self.client.post(url, data=data, content_type='application/json', headers=headers or {})

    def host_headers(self) -> dict:
        return {'X-Host-Code': kitconfig.host_code()}

    def fake_demo(self) -> None:
        """The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry."""
        def answer(sent):
            body = sent.json()
            now = timeutil.now_ms()
            return 200, {
                'success': True, 'meeting_id': body.get('meeting_id', 'MH26123099'), 'passcode': 'pass1234', 'jwt': f"jwt-{body['role']}",
                'domain': 'meethour.io', 'api_key': 'key', 'starts_at': timeutil.iso(now), 'expires_at': timeutil.iso(now + 10 * 60_000),
            }
        self.http.route('starter-kits/demo/token', answer)

    def fake_live(self) -> None:
        """Meet Hour API answers for live mode."""
        self.http.route('api.meethour.test/oauth/token', (200, {'access_token': 'at', 'expires_in': 3600}))
        self.http.route('api/v1.2/meeting/schedulemeeting', (200, {'success': True, 'data': {'meeting_id': 'MHR1', 'passcode': 'pw'}}))
        self.http.route('api/v1.2/getjwt', (200, {'success': True, 'jwt': 'live-jwt'}))

    def sent(self, part: str):
        """The JSON body of the last request sent to a URL containing part."""
        found = [s for s in self.http.sent if part in s.url]
        return found[-1].json() if found else None

    def sent_count(self, part: str) -> int:
        return sum(1 for s in self.http.sent if part in s.url)

    # ---- Booking helpers -------------------------------------------------------------------------------------------------

    def next_weekday(self) -> str:
        """The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD, in UTC."""
        d = timeutil.local(timeutil.now_ms(), 'UTC').date() + timedelta(days=1)
        while d.weekday() >= 5:
            d += timedelta(days=1)
        return d.isoformat()

    def first_free_slot(self) -> str:
        return next(s for s in service.slots(self.next_weekday())['slots'] if s['available'])['startsAt']

    def signature(self, body: bytes | str, secret: str = 'demo-secret') -> str:
        return meethour.sign(body.encode() if isinstance(body, str) else body, secret)

    def assert_kit_error(self, fn, code: str, status: int | None = None):
        from ..errors import KitError
        with self.assertRaises(KitError) as ctx:
            fn()
        self.assertEqual(code, ctx.exception.code)
        if status is not None:
            self.assertEqual(status, ctx.exception.status)
        return ctx.exception


def monday_06_utc() -> int:
    """Next Monday 06:00 UTC, as milliseconds."""
    today = date.fromtimestamp(timeutil.now_ms() / 1000)
    monday = today + timedelta(days=(7 - today.weekday()) % 7 or 7)
    return timeutil.zoned(monday.isoformat(), 6, 0, 'UTC')
