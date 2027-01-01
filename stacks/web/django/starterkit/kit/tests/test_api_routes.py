"""One test per kit API route: status, JSON shape (contract/kit-api.md) and no caching."""
from .. import kitconfig as kit
from ..models import Booking
from .base import KitTestCase


class KitApiRouteTests(KitTestCase):
    def book(self) -> dict:
        r = self.post('/api/kit/bookings', {'name': 'Jordan Reyes', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})
        self.assertEqual(201, r.status_code)
        return r.json()

    def test_get_health(self):
        r = self.get('/api/kit/health')
        self.assertEqual(200, r.status_code)
        self.assertEqual('no-store', r['Cache-Control'])
        self.assertEqual({'ok': True, 'mode': 'demo', 'theme': 'clinic', 'useCase': 'telehealth', 'version': kit.catalog()['version']}, r.json())

    def test_get_config(self):
        c = self.get('/api/kit/config').json()
        self.assertEqual('demo', c['mode'])
        self.assertEqual('Clinic', c['appName'])
        self.assertEqual('clinic', c['theme']['key'])
        self.assertEqual('http://kit.test/themes/clinic.jpg', c['theme']['photoUrl'])
        self.assertEqual('telehealth', c['useCase']['key'])
        self.assertEqual({'domain': 'meethour.io'}, c['conference'])
        self.assertEqual('demo', c['hostCodeHint'])
        self.assertIsNone(c['brand'])
        self.assertIsNone(c['payments'])
        self.assertEqual('UTC', c['timezone'])
        self.assertTrue({'primary', 'primary_hover', 'dark', 'accent'} <= set(c['theme']['colors']))
        self.assertTrue({'title', 'features', 'videofeatures'} <= set(c['theme']['texts']))
        self.assertTrue({'flow', 'copy', 'session', 'conference'} <= set(c['useCase']))
        self.set_env(KIT_PUBLIC_URL='')
        self.assertEqual('http://testserver/themes/clinic.jpg', self.get('/api/kit/config').json()['theme']['photoUrl'])

    def test_get_slots(self):
        date = self.next_weekday()
        r = self.get(f'/api/kit/slots?date={date}').json()
        self.assertEqual(date, r['date'])
        self.assertEqual('UTC', r['timezone'])
        self.assertEqual(16, len(r['slots']))
        self.assertEqual({'startsAt', 'available'}, set(r['slots'][0]))
        bad = self.get('/api/kit/slots')
        self.assertEqual(422, bad.status_code)
        self.assertEqual({'error': 'invalid_date', 'message': 'Use a date like 2026-12-30.'}, bad.json())

    def test_get_sessions(self):
        self.use_case('classroom')
        r = self.get('/api/kit/sessions').json()
        self.assertEqual(3, len(r['sessions']))
        self.assertEqual({'id', 'title', 'kind', 'startsAt', 'durationMin', 'capacity', 'seatsLeft', 'status', 'hasMeeting'}, set(r['sessions'][0]))
        self.assertEqual('group', r['sessions'][0]['kind'])

    def test_get_sessions_is_empty_for_one_to_one_kits(self):
        self.assertEqual({'sessions': []}, self.get('/api/kit/sessions').json())  # they book free times

    def test_post_bookings(self):
        r = self.book()
        self.assertEqual(['booking', 'session', 'guestToken'], list(r))
        self.assertEqual(['id', 'sessionId', 'name', 'email', 'notes', 'status', 'paymentStatus', 'createdAt', 'updatedAt'], list(r['booking']))
        self.assertEqual('slot', r['session']['kind'])
        self.assertEqual(0, r['session']['seatsLeft'])
        self.assertFalse(r['session']['hasMeeting'])
        self.assertRegex(r['guestToken'], r'^[A-Za-z0-9_-]{43,}$')
        self.assertRegex(r['booking']['createdAt'], r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$')
        bad = self.post('/api/kit/bookings', {'name': '', 'email': 'x@y.z'})
        self.assertEqual(422, bad.status_code)
        self.assertEqual({'error': 'invalid', 'message': 'Please enter your name.'}, bad.json())
        self.assertEqual(422, self.post('/api/kit/bookings', raw='not json').status_code)
        self.assertEqual(422, self.post('/api/kit/bookings', raw='[1, 2]').status_code)

    def test_get_booking(self):
        r = self.book()
        bid, token = r['booking']['id'], r['guestToken']
        got = self.get(f'/api/kit/bookings/{bid}', {'X-Booking-Token': token}).json()
        self.assertEqual(bid, got['booking']['id'])
        self.assertEqual(r['session']['id'], got['session']['id'])
        self.assertNotIn('tokenHash', got['booking'])
        self.assertNotIn('token_hash', got['booking'])
        self.assertEqual(200, self.get(f'/api/kit/bookings/{bid}?token={token}').status_code)
        missing = self.get(f'/api/kit/bookings/{bid}')
        self.assertEqual(404, missing.status_code)
        self.assertEqual('not_found', missing.json()['error'])
        self.assertEqual(404, self.get('/api/kit/bookings/b_missing', {'X-Booking-Token': token}).status_code)

    def test_post_booking_checkin(self):
        r = self.book()
        url = f"/api/kit/bookings/{r['booking']['id']}/checkin"
        self.assertEqual('waiting', self.post(url, {}, {'X-Booking-Token': r['guestToken']}).json()['booking']['status'])
        self.assertEqual(404, self.post(url, {}, {'X-Booking-Token': 'x'}).status_code)

    def test_post_booking_join(self):
        self.fake_demo()
        r = self.book()
        url = f"/api/kit/bookings/{r['booking']['id']}/join"
        early = self.post(url, {}, {'X-Booking-Token': r['guestToken']})
        self.assertEqual(409, early.status_code)
        self.assertEqual('not_admitted', early.json()['error'])
        Booking.objects.filter(id=r['booking']['id']).update(status='admitted')
        join = self.post(url, {}, {'X-Booking-Token': r['guestToken']}).json()['join']
        for key in ['domain', 'meetingId', 'jwt', 'passcode', 'apiKey', 'displayName', 'role', 'demo', 'expiresAt', 'scriptUrl', 'apiBase', 'conference', 'joinUrl']:
            self.assertIn(key, join)
        self.assertEqual(['toolbar', 'config', 'featureFlags'], list(join['conference']))
        self.assertIn('tile-view.enabled', join['conference']['featureFlags'])
        self.assertIn('prejoinPageEnabled', join['conference']['config'])

    def test_post_host_login_and_logout(self):
        self.assertIn('kit_host', self.post('/api/kit/host/login', {'code': 'demo'}).cookies)
        self.assertEqual({'ok': True}, self.post('/api/kit/host/logout').json())

    def test_get_host_overview(self):
        o = self.get('/api/kit/host/overview', self.host_headers()).json()
        self.assertEqual('demo', o['mode'])
        self.assertEqual(1, len(o['waiting']))
        self.assertEqual(2, len(o['upcoming']))
        self.assertEqual([], o['events'])
        self.assertEqual([], o['orders'])
        self.assertTrue({'booking', 'session'} <= set(o['waiting'][0]))
        self.assertTrue({'id', 'name'} <= set(o['upcoming'][0]['bookings'][0]))

    def test_post_host_sessions(self):
        start = self.next_weekday() + 'T10:00:00Z'
        r = self.post('/api/kit/host/sessions', {'title': 'Extra', 'startsAt': start}, self.host_headers())
        self.assertEqual(422, r.status_code)
        self.assertEqual({'error': 'invalid', 'message': 'This kit books sessions from free times instead.'}, r.json())
        self.use_case('classroom')
        s = self.post('/api/kit/host/sessions', {'title': 'Algebra', 'startsAt': start, 'durationMin': 2, 'capacity': 99999}, self.host_headers())
        self.assertEqual(201, s.status_code)
        self.assertEqual(('Algebra', 5, 10000, 'group'), tuple(s.json()['session'][k] for k in ('title', 'durationMin', 'capacity', 'kind')))
        self.assertEqual(422, self.post('/api/kit/host/sessions', {'title': 'Algebra', 'startsAt': '2020-01-01T10:00:00Z'}, self.host_headers()).status_code)
        d = self.post('/api/kit/host/sessions', {'title': 'Defaults', 'startsAt': start}, self.host_headers()).json()['session']
        self.assertEqual((45, 30), (d['durationMin'], d['capacity']))

    def test_post_host_booking_admit(self):
        waiting = self.get('/api/kit/host/overview', self.host_headers()).json()['waiting'][0]['booking']['id']
        self.assertEqual('admitted', self.post(f'/api/kit/host/bookings/{waiting}/admit', {}, self.host_headers()).json()['booking']['status'])
        self.assertEqual(404, self.post('/api/kit/host/bookings/b_nope/admit', {}, self.host_headers()).status_code)

    def test_post_host_session_join(self):
        self.fake_demo()
        session = self.get('/api/kit/host/overview', self.host_headers()).json()['upcoming'][0]['session']['id']
        join = self.post(f'/api/kit/host/sessions/{session}/join', {'name': 'Dr. Ada'}, self.host_headers()).json()['join']
        self.assertEqual(('host', 'Dr. Ada', True), (join['role'], join['displayName'], join['demo']))
        self.assertEqual('host', self.sent('demo/token')['role'])
        missing = self.post('/api/kit/host/sessions/s_nope/join', {}, self.host_headers())
        self.assertEqual(404, missing.status_code)
        self.assertEqual('not_found', missing.json()['error'])

    def test_get_host_contacts(self):
        c = self.get('/api/kit/host/contacts', self.host_headers()).json()['contacts']
        self.assertEqual(6, len(c))
        self.assertEqual({'id': 'demo-1', 'name': 'Jordan Reyes', 'email': 'jordan@example.com'}, c[0])
        self.assertEqual('mateo@example.com', c[4]['email'])

    def test_get_host_recordings(self):
        self.assertEqual({'recordings': []}, self.get('/api/kit/host/recordings', self.host_headers()).json())

    def test_unknown_routes_answer_404_json(self):
        self.assertEqual({'error': 'not_found', 'message': 'No such kit API route.'}, self.get('/api/kit/nope').json())
        self.assertEqual(404, self.get('/api/kit/nope').status_code)
        self.assertEqual(404, self.get('/api/kit/bookings').status_code)
        self.assertEqual(404, self.post('/api/kit/health').status_code)
        self.assertEqual(404, self.get('/api/kit').status_code)
        self.assertEqual(404, self.get('/api/kit/host/nope', self.host_headers()).status_code)
        self.assertEqual(404, self.get('/api/kit/host/sessions', self.host_headers()).status_code)
        self.assertEqual(404, self.get('/api/webhooks/meethour').status_code)
        self.assertEqual('application/json', self.get('/api/other').headers['Content-Type'])
