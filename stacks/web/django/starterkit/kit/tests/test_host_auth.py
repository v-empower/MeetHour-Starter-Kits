"""Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); anything else is 401 { error: "host_auth" }."""
import hashlib

from .. import kitconfig as kit
from .. import service
from .base import KitTestCase

HOST_ROUTES = [
    ('GET', '/api/kit/host/overview'), ('POST', '/api/kit/host/sessions'), ('POST', '/api/kit/host/bookings/b_x/admit'),
    ('POST', '/api/kit/host/sessions/s_x/join'), ('POST', '/api/kit/host/sessions/s_x/observe'), ('GET', '/api/kit/host/contacts'),
    ('GET', '/api/kit/host/recordings'), ('POST', '/api/kit/host/webhook-test'), ('GET', '/api/kit/host/conference'),
    ('POST', '/api/kit/host/conference'), ('POST', '/api/kit/host/conference/reset'), ('GET', '/api/kit/host/unknown'),
    ('GET', '/api/kit/host/sessions'),
]


class HostAuthTests(KitTestCase):
    def call(self, method, url, headers=None):
        return self.get(url, headers) if method == 'GET' else self.post(url, {}, headers)

    def test_host_routes_answer_401_without_the_host_code(self):
        for method, url in HOST_ROUTES:
            with self.subTest(url=url, method=method):
                r = self.call(method, url)
                self.assertEqual(401, r.status_code)
                self.assertEqual({'error': 'host_auth', 'message': 'Sign in with the host code.'}, r.json())
                self.assertEqual(401, self.call(method, url, {'X-Host-Code': 'wrong'}).status_code)
                self.client.cookies['kit_host'] = 'forged'
                self.assertEqual(401, self.call(method, url).status_code)
                del self.client.cookies['kit_host']

    def test_login_sets_an_http_only_same_site_lax_cookie_with_the_hash_of_the_code(self):
        r = self.post('/api/kit/host/login', {'code': 'nope'})
        self.assertEqual(401, r.status_code)
        self.assertEqual({'error': 'host_auth', 'message': 'That host code is not right.'}, r.json())
        r = self.post('/api/kit/host/login', {'code': 'demo'})
        self.assertEqual(200, r.status_code)
        self.assertEqual({'ok': True}, r.json())
        cookie = r.cookies['kit_host']
        self.assertEqual(hashlib.sha256(b'demo:meethour-kit-host').hexdigest(), cookie.value)
        self.assertEqual(service.host_cookie_value(), cookie.value)
        self.assertTrue(cookie['httponly'])
        self.assertEqual('Lax', cookie['samesite'])
        self.assertEqual('/', cookie['path'])
        self.assertEqual(12 * 3600, cookie['max-age'])
        self.assertFalse(cookie['secure'])  # http://kit.test

        r = self.get('/api/kit/host/overview')  # the test client keeps the cookie
        self.assertEqual(200, r.status_code)
        self.assertEqual({'waiting', 'upcoming', 'events', 'orders', 'mode'}, set(r.json()))

    def test_the_cookie_is_secure_on_https(self):
        self.set_env(KIT_PUBLIC_URL='https://kit.example.com')
        self.assertTrue(self.post('/api/kit/host/login', {'code': 'demo'}).cookies['kit_host']['secure'])

    def test_mobile_apps_send_x_host_code(self):
        self.assertEqual(200, self.get('/api/kit/host/overview', {'X-Host-Code': 'demo'}).status_code)
        self.set_env(HOST_ACCESS_CODE='clinic-2026')
        self.assertEqual(401, self.get('/api/kit/host/overview', {'X-Host-Code': 'demo'}).status_code)
        self.assertEqual(200, self.get('/api/kit/host/overview', {'X-Host-Code': 'clinic-2026'}).status_code)
        self.client.cookies['kit_host'] = hashlib.sha256(b'demo:meethour-kit-host').hexdigest()  # the old code's cookie
        self.assertEqual(401, self.get('/api/kit/host/overview').status_code)

    def test_a_cookie_signed_change_must_come_from_the_kits_own_pages(self):
        self.client.cookies['kit_host'] = service.host_cookie_value()
        waiting = self.get('/api/kit/host/overview').json()['waiting'][0]['booking']['id']
        r = self.post(f'/api/kit/host/bookings/{waiting}/admit', {}, {'Origin': 'https://evil.example'})
        self.assertEqual(401, r.status_code)
        self.assertEqual(200, self.post(f'/api/kit/host/bookings/{waiting}/admit', {}, {'Origin': 'http://testserver'}).status_code)
        self.assertEqual(200, self.post(f'/api/kit/host/bookings/{waiting}/admit', {}, {'Origin': 'http://kit.test'}).status_code)  # KIT_PUBLIC_URL
        self.assertEqual(200, self.post(f'/api/kit/host/bookings/{waiting}/admit').status_code)  # not a browser
        # The mobile header is not a cookie: no origin check.
        del self.client.cookies['kit_host']
        self.assertEqual(200, self.post(f'/api/kit/host/bookings/{waiting}/admit', {}, {'Origin': 'https://evil.example', 'X-Host-Code': 'demo'}).status_code)

    def test_logout_clears_the_cookie(self):
        r = self.post('/api/kit/host/logout')
        self.assertEqual({'ok': True}, r.json())
        self.assertEqual('', r.cookies['kit_host'].value)
        self.assertEqual(0, r.cookies['kit_host']['max-age'])

    def test_live_mode_needs_a_host_code(self):
        self.live_mode()
        self.set_env(HOST_ACCESS_CODE='')
        self.assertEqual('', kit.host_code())
        self.assertEqual(401, self.post('/api/kit/host/login', {'code': ''}).status_code)
        self.assertEqual(401, self.post('/api/kit/host/login', {'code': 'demo'}).status_code)
        self.assertEqual(401, self.get('/api/kit/host/overview', {'X-Host-Code': ''}).status_code)

    def test_the_host_page_renders_with_the_cookie(self):
        self.client.cookies['kit_host'] = service.host_cookie_value()
        r = self.get('/host?tab=settings')
        self.assertEqual(200, r.status_code)
        self.assertContains(r, 'id="host"')
