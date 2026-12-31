"""Host sign-in (contract › Host endpoints): the host code, the kit_host cookie (web) and X-Host-Code (mobile)."""
import hashlib

from conftest import book, host_login


def test_a_wrong_or_missing_code_is_refused(client):
    for body in ({'code': 'wrong'}, {}, {'code': ['demo']}, ['demo'], 'demo'):
        r = client.post('/api/kit/host/login', json=body)
        assert r.status_code == 401 and r.json()['error'] == 'host_auth'
    assert client.get('/api/kit/host/overview').status_code == 401


def test_signing_in_sets_an_http_only_lax_cookie_with_a_hash_not_the_code(client):
    r = client.post('/api/kit/host/login', json={'code': 'demo'})
    assert r.status_code == 200 and r.json() == {'ok': True}
    cookie = r.headers['Set-Cookie']
    assert cookie.startswith('kit_host=') and 'HttpOnly' in cookie and 'samesite=lax' in cookie.lower() and 'Path=/' in cookie
    assert 'Max-Age=43200' in cookie and 'Secure' not in cookie
    value = cookie.split(';')[0].split('=', 1)[1]
    assert value == hashlib.sha256(b'demo:meethour-kit-host').hexdigest() and 'demo' not in value
    assert client.get('/api/kit/host/overview').status_code == 200


def test_the_cookie_is_secure_when_the_kit_runs_on_https(client, kit):
    kit.env(KIT_PUBLIC_URL='https://kit.example.com')
    assert 'Secure' in client.post('/api/kit/host/login', json={'code': 'demo'}).headers['Set-Cookie']


def test_mobile_apps_send_the_host_code_header(client):
    assert client.get('/api/kit/host/overview', headers={'X-Host-Code': 'demo'}).status_code == 200
    assert client.get('/api/kit/host/overview', headers={'X-Host-Code': 'nope'}).status_code == 401


def test_signing_out_clears_the_cookie(client):
    host_login(client)
    assert client.post('/api/kit/host/logout').status_code == 200
    assert client.get('/api/kit/host/overview').status_code == 401


def test_live_mode_needs_its_own_host_code(client, kit):
    kit.live(host_code='')
    kit.env(HOST_ACCESS_CODE='')
    assert client.post('/api/kit/host/login', json={'code': 'demo'}).status_code == 401
    assert client.post('/api/kit/host/login', json={'code': ''}).status_code == 401
    kit.env(HOST_ACCESS_CODE='letmein')
    host_login(client, 'letmein')


def test_a_cookie_signed_change_from_another_site_is_refused(client):
    host_login(client)
    r = client.post('/api/kit/host/conference/reset', headers={'Origin': 'https://evil.example'})
    assert r.status_code == 401
    assert client.post('/api/kit/host/conference/reset', headers={'Origin': 'http://localhost'}).status_code == 200


def test_every_host_route_needs_the_code_and_unknown_ones_answer_json(client):
    r = book(client)
    for method, path in (('get', '/api/kit/host/overview'), ('get', '/api/kit/host/contacts'), ('get', '/api/kit/host/recordings'),
                         ('get', '/api/kit/host/conference'), ('post', '/api/kit/host/conference'), ('post', '/api/kit/host/conference/reset'),
                         ('post', '/api/kit/host/webhook-test'), ('post', '/api/kit/host/sessions'),
                         ('post', f"/api/kit/host/bookings/{r['booking']['id']}/admit"),
                         ('post', f"/api/kit/host/sessions/{r['session']['id']}/join"),
                         ('post', f"/api/kit/host/sessions/{r['session']['id']}/observe"), ('get', '/api/kit/host/nope')):
        res = client.request(method.upper(), path, json={})
        assert res.status_code == 401 and res.json()['error'] == 'host_auth', path
    host_login(client)
    res = client.get('/api/kit/host/nope')
    assert res.status_code == 404 and res.json()['error'] == 'not_found'


def test_the_host_dashboard_tabs(client):
    host_login(client)
    o = client.get('/api/kit/host/overview').json()
    assert set(o) == {'waiting', 'upcoming', 'events', 'orders', 'mode'}
    assert [c['name'] for c in client.get('/api/kit/host/contacts').json()['contacts']][:2] == ['Jordan Reyes', 'Priya Nair']
    assert client.get('/api/kit/host/recordings').json() == {'recordings': []}


def test_sign_in_tries_are_limited(client):
    for _ in range(30):
        client.post('/api/kit/host/login', json={'code': 'wrong'})
    r = client.post('/api/kit/host/login', json={'code': 'demo'})
    assert r.status_code == 429 and r.json()['error'] == 'too_many'
