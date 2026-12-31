"""
One httpx client for every call the kit makes: the Meet Hour REST API, the demo token service, Stripe Checkout and the
host's webhook test. It keeps connections open between calls and is safe to share between threads. Tests replace
client() with one whose transport answers locally (tests/conftest.py).
"""
import threading

import httpx

USER_AGENT = 'meethour-starter-kit-fastapi/1.1'
TIMEOUT = httpx.Timeout(20.0, connect=8.0)

# What a failed call raises: no connection, a timeout, a bad URL in .env.
ERRORS = (httpx.HTTPError, httpx.InvalidURL)

_client: httpx.Client | None = None
_lock = threading.Lock()


def client() -> httpx.Client:
    global _client
    with _lock:
        if _client is None:
            _client = httpx.Client(timeout=TIMEOUT, headers={'User-Agent': USER_AGENT})
        return _client
