"""The FastAPI app itself: every contract route is there (and in the API docs), the request models, body size, the webhook test's own address."""
from conftest import host_login
from app import service
from app.models import BookingIn, ConferenceIn, OrderIn, SessionIn

# contract/kit-api.md 1.1: every route, by method.
CONTRACT = {
    ('get', '/api/kit/health'), ('get', '/api/kit/config'), ('get', '/api/kit/slots'), ('get', '/api/kit/sessions'),
    ('post', '/api/kit/bookings'), ('get', '/api/kit/bookings/{booking_id}'), ('post', '/api/kit/bookings/{booking_id}/checkin'),
    ('post', '/api/kit/bookings/{booking_id}/join'), ('post', '/api/kit/bookings/{booking_id}/pay'), ('get', '/api/kit/products'),
    ('post', '/api/kit/orders'), ('get', '/api/kit/orders/{order_id}'),
    ('post', '/api/kit/host/login'), ('post', '/api/kit/host/logout'), ('get', '/api/kit/host/overview'),
    ('post', '/api/kit/host/sessions'), ('post', '/api/kit/host/bookings/{booking_id}/admit'),
    ('post', '/api/kit/host/sessions/{session_id}/join'), ('post', '/api/kit/host/sessions/{session_id}/observe'),
    ('get', '/api/kit/host/contacts'), ('get', '/api/kit/host/recordings'), ('post', '/api/kit/host/webhook-test'),
    ('get', '/api/kit/host/conference'), ('post', '/api/kit/host/conference'), ('post', '/api/kit/host/conference/reset'),
    ('post', '/api/webhooks/meethour'), ('post', '/api/webhooks/stripe'),
}


def test_every_contract_route_is_in_the_api_docs_and_nothing_else(client):
    spec = client.get('/api/openapi.json').json()
    routes = {(method, path) for path, ops in spec['paths'].items() for method in ops}
    assert routes == CONTRACT
    booking = spec['components']['schemas']['BookingIn']['properties']
    assert set(booking) == {'name', 'email', 'notes', 'startsAt', 'sessionId'}
    docs = client.get('/api/docs')
    assert docs.status_code == 200 and '/api/openapi.json' in docs.text
    assert client.get('/docs').status_code == 404 and client.get('/redoc').status_code == 404


def test_the_models_never_refuse_a_body():
    b = BookingIn.model_validate({'name': 42, 'email': None, 'sessionId': 7, 'other': 1})
    assert (b.name, b.email, b.notes, b.sessionId) == ('42', '', '', '7')
    assert BookingIn.model_validate(['Jordan']) == BookingIn() and BookingIn.model_validate('x') == BookingIn()
    c = ConferenceIn.model_validate({'toolbar': 'microphone', 'themeColors': 'yes', 'config': [1], 'configSource': 5})
    assert c.toolbar is None and c.themeColors is None and c.config is None and c.configSource == '5'
    c = ConferenceIn.model_validate({'toolbar': ['hangup'], 'themeColors': False, 'config': {'a': 1}})
    assert c.toolbar == ['hangup'] and c.themeColors is False and c.config == {'a': 1}
    s = SessionIn.model_validate({'durationMin': '45', 'capacity': True, 'title': ['x']})
    assert s.durationMin == 45 and s.capacity == 0 and s.title == ''
    assert OrderIn.model_validate({'quantity': True}).quantity is True  # the service refuses it (1-10 only)


def test_big_bodies_are_refused(client):
    r = client.post('/api/kit/bookings', content=b'{"name":"' + b'x' * (1024 * 1024) + b'"}', headers={'Content-Type': 'application/json'})
    assert r.status_code == 413 and r.json()['error'] == 'too_large'


def test_errors_are_json_under_api_and_pages_otherwise(client):
    r = client.get('/api/kit/bookings/nope')
    assert r.status_code == 404 and r.json() == {'error': 'not_found', 'message': 'This booking was not found.'}
    assert r.headers['content-type'].startswith('application/json') and r.headers['cache-control'] == 'no-store'
    page = client.get('/visit/b_1')
    assert page.status_code == 200 and page.headers['content-type'].startswith('text/html') and 'cache-control' not in page.headers


def test_the_webhook_test_posts_to_the_servers_own_address(client, kit, http):
    kit.env(PORT='8000')
    http.on('POST', 'http://127.0.0.1:8000/api/webhooks/meethour',
            lambda c: (200, service.receive_webhook(c['raw'], c['headers'].get('x-signature'))))
    host_login(client)
    event = client.post('/api/kit/host/webhook-test').json()['event']
    sent = http.sent('/api/webhooks/meethour')
    assert sent['url'] == 'http://127.0.0.1:8000/api/webhooks/meethour' and sent['headers']['content-type'] == 'application/json'
    assert event['type'] == 'test' and event['verified'] is True and http.count('/api/webhooks/meethour') == 1
