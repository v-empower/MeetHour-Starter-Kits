"""Booking, waiting room, admit and join (demo mode unless said otherwise)."""
import hashlib
from datetime import timedelta

from .. import kitconfig as kit
from .. import service, timeutil
from ..errors import MeetHourError
from ..models import Booking, Session
from .base import KitTestCase, monday_06_utc


class BookingFlowTests(KitTestCase):
    def test_books_a_free_slot_waits_is_admitted_and_joins_a_demo_meeting_with_the_kit_settings(self):
        self.fake_demo()
        slot = self.first_free_slot()
        r = service.create_booking({'name': 'Jordan Reyes', 'email': 'jordan@example.com', 'startsAt': slot})
        booking, token = r['booking'], r['guestToken']
        self.assertEqual('booked', booking['status'])
        self.assertEqual('none', booking['paymentStatus'])
        self.assert_kit_error(lambda: service.create_booking({'name': 'Sam', 'email': 'sam@example.com', 'startsAt': slot}), 'taken', 409)
        self.assert_kit_error(lambda: service.join(booking['id'], token), 'not_admitted', 409)
        self.assert_kit_error(lambda: service.join(booking['id'], 'wrong-token'), 'not_found', 404)
        self.assertEqual('waiting', service.checkin(booking['id'], token)['booking']['status'])
        self.assertEqual('admitted', service.admit(booking['id'])['booking']['status'])

        join = service.join(booking['id'], token)['join']
        self.assertEqual('MH26123099', join['meetingId'])
        self.assertEqual('jwt-guest', join['jwt'])
        self.assertTrue(join['demo'])
        self.assertEqual('guest', join['role'])
        self.assertEqual('Jordan Reyes', join['displayName'])
        self.assertEqual('https://api.meethour.test/libs/v2.4.6/external_api.min.js', join['scriptUrl'])
        self.assertEqual('https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest', join['joinUrl'])
        self.assertEqual(kit.use_case()['conference']['toolbar'], join['conference']['toolbar'])
        self.assertEqual('joined', Booking.objects.get(id=booking['id']).status)

        sent = self.sent('demo/token')
        self.assertEqual('guest', sent['role'])
        self.assertEqual(kit.use_case()['conference']['toolbar'], sent['ui_config']['TOOLBAR_BUTTONS'])
        self.assertEqual('true', sent['ui_config']['applyMeetingSettings'])
        self.assertIs(True, sent['config']['prejoinPageEnabled'])
        self.assertIn('ALLOW_GUEST', sent['options'])
        self.assertNotIn('meeting_id', sent)  # a new demo meeting
        self.assertIs(False, sent['lobby'])

        # The host joins the same demo meeting.
        host = service.host_join(booking['sessionId'])['join']
        self.assertEqual('MH26123099', host['meetingId'])
        self.assertEqual('host', host['role'])
        self.assertEqual('MH26123099', self.sent('demo/token')['meeting_id'])
        self.assertEqual('live', Session.objects.get(id=booking['sessionId']).status)

    def test_demo_joins_use_the_conference_domain_of_the_demo_answer(self):
        self.set_env(MEETHOUR_CONFERENCE_DOMAIN='own.example.com')

        def answer(sent):
            now = timeutil.now_ms()
            return 200, {'success': True, 'meeting_id': 'MHD1', 'passcode': 'pc', 'jwt': f"jwt-{sent.json()['role']}", 'domain': 'demo.meethour.io',
                         'api_key': None, 'expires_at': timeutil.iso(now + 600_000), 'starts_at': timeutil.iso(now)}
        self.http.route('demo/token', answer)
        session = service.overview()['upcoming'][0]['session']['id']
        join = service.host_join(session)['join']
        self.assertEqual('demo.meethour.io', join['domain'])
        self.assertEqual('https://demo.meethour.io/MHD1?pcode=pc&mt=jwt-host', join['joinUrl'])

    def test_host_and_guests_get_tokens_by_role_in_the_same_meeting(self):
        self.fake_demo()
        waiting = service.overview()['waiting'][0]
        bid, sid = waiting['booking']['id'], waiting['session']['id']
        host = self.post(f'/api/kit/host/sessions/{sid}/join', {}, self.host_headers()).json()['join']
        self.assertEqual(('host', 'host'), (host['role'], self.sent('demo/token')['role']))
        # No host token without the host code, whatever the body says.
        self.assertEqual(401, self.post(f'/api/kit/host/sessions/{sid}/join', {'role': 'host'}).status_code)
        r = service.create_booking({'name': 'Lena Fischer', 'email': 'lena@example.com', 'startsAt': self.first_free_slot()})
        service.admit(r['booking']['id'])
        guest = service.join(r['booking']['id'], r['guestToken'])['join']
        self.assertEqual(('guest', 'guest'), (guest['role'], self.sent('demo/token')['role']))
        # The waiting guest's session: the host's demo meeting is reused for its guests.
        service.admit(bid)
        token_join = self.sent_count('demo/token')
        self.assertEqual(host['meetingId'], service.host_join(sid)['join']['meetingId'])
        self.assertEqual(host['meetingId'], self.sent('demo/token')['meeting_id'])
        self.assertEqual(token_join + 1, self.sent_count('demo/token'))

    def test_says_demo_meetings_are_unavailable_when_the_portal_refuses(self):
        self.http.route('api.meethour.test', (503, {'success': False, 'reason': 'unavailable', 'message': 'Demo meetings are not available right now.'}))
        waiting = service.overview()['waiting'][0]
        service.admit(waiting['booking']['id'])
        with self.assertRaises(MeetHourError):
            service.host_join(waiting['session']['id'])

    def test_answers_503_demo_unavailable_when_the_demo_endpoint_is_not_there(self):
        self.http.route('api.meethour.test', (404, '<html>Not Found</html>'))
        session = service.overview()['upcoming'][0]['session']
        r = self.post(f"/api/kit/host/sessions/{session['id']}/join", {}, self.host_headers())
        self.assertEqual(503, r.status_code)
        self.assertEqual('demo_unavailable', r.json()['error'])
        self.assertEqual('unavailable', r.json()['code'])
        self.assertEqual('Demo meetings are not available right now.', r.json()['message'])

    def test_answers_503_when_the_portal_cannot_be_reached(self):
        import requests

        def refuse(sent):
            raise requests.ConnectionError('refused')
        self.http.route('api.meethour.test', refuse)
        session = service.overview()['upcoming'][0]['session']
        r = self.post(f"/api/kit/host/sessions/{session['id']}/join", {}, self.host_headers())
        self.assertEqual(503, r.status_code)
        self.assertEqual('demo_unavailable', r.json()['error'])

    def test_asks_for_a_new_demo_meeting_when_the_old_one_is_unknown(self):
        calls = []

        def answer(sent):
            calls.append(sent.json())
            if 'meeting_id' in sent.json():
                return 404, {'success': False, 'reason': 'unknown_meeting', 'message': 'Gone'}
            return 200, {'success': True, 'meeting_id': 'MHNEW', 'passcode': 'p', 'jwt': 'j', 'domain': '', 'api_key': None,
                         'expires_at': timeutil.iso(timeutil.now_ms() + 600_000)}
        self.http.route('demo/token', answer)
        now = timeutil.now()
        Session.objects.create(id='s_old', title='T', kind='slot', starts_at=now, duration_min=30, capacity=1, status='scheduled', created_at=now,
                               meeting_id='MHOLD', demo_expires_at=timeutil.iso(timeutil.now_ms() + 300_000))
        join = service.host_join('s_old')['join']
        self.assertEqual(2, len(calls))
        self.assertEqual('MHOLD', calls[0]['meeting_id'])
        self.assertEqual('MHNEW', join['meetingId'])
        self.assertEqual('meethour.io', join['domain'])
        self.assertEqual('', join['apiKey'])
        self.assertEqual('MHNEW', Session.objects.get(id='s_old').meeting_id)

    def test_an_expired_demo_meeting_is_not_reused(self):
        self.fake_demo()
        now = timeutil.now()
        Session.objects.create(id='s_exp', title='T', kind='slot', starts_at=now, duration_min=30, capacity=1, status='scheduled', created_at=now,
                               meeting_id='MHOLD', demo_expires_at=timeutil.iso(timeutil.now_ms() + 10_000))
        service.host_join('s_exp')
        self.assertNotIn('meeting_id', self.sent('demo/token'))

    def test_seeds_a_class_timetable_for_group_use_cases_and_enforces_seats(self):
        self.use_case('classroom')
        sessions = service.sessions()['sessions']
        self.assertGreaterEqual(len(sessions), 3)
        s = sessions[0]
        self.assertEqual(30, s['capacity'])
        self.assertEqual(27, s['seatsLeft'])  # three sample bookings
        r = service.create_booking({'name': 'Lena Fischer', 'email': 'lena@example.com', 'sessionId': s['id']})
        self.assertEqual(s['seatsLeft'] - 1, r['session']['seatsLeft'])
        stored = Booking.objects.get(id=r['booking']['id']).token_hash
        self.assertNotEqual(r['guestToken'], stored)
        self.assertEqual(hashlib.sha256(r['guestToken'].encode()).hexdigest(), stored)
        self.assertGreaterEqual(len(r['guestToken']), 43)

        Session.objects.filter(id=s['id']).update(capacity=4)
        self.assert_kit_error(lambda: service.create_booking({'name': 'Mateo', 'email': 'mateo@example.com', 'sessionId': s['id']}), 'full', 409)
        self.assert_kit_error(lambda: service.create_booking({'name': 'Mateo', 'email': 'mateo@example.com', 'sessionId': 'nope'}), 'not_found', 404)

    def test_full_message_comes_from_the_use_case_copy(self):
        self.use_case('webinar')
        s = service.sessions()['sessions'][0]
        Session.objects.filter(id=s['id']).update(capacity=3)
        r = self.post('/api/kit/bookings', {'name': 'Aiko', 'email': 'aiko@example.com', 'sessionId': s['id']})
        self.assertEqual(409, r.status_code)
        self.assertEqual({'error': 'full', 'message': kit.use_case()['copy']['book']['full']}, r.json())

    def test_validates_name_email_and_the_slot(self):
        self.assert_kit_error(lambda: service.create_booking({'name': '  ', 'email': 'a@b.co'}), 'invalid', 422)
        self.assert_kit_error(lambda: service.create_booking({'name': 'Jo', 'email': 'not-an-email'}), 'invalid', 422)
        self.assert_kit_error(lambda: service.create_booking({'name': 'Jo', 'email': 'jo@example.com'}), 'invalid_slot', 422)
        self.assert_kit_error(lambda: service.create_booking({'name': 'Jo', 'email': 'jo@example.com', 'startsAt': 'tomorrow'}), 'invalid_slot', 422)
        self.assert_kit_error(lambda: service.create_booking({'name': 'Jo', 'email': 'jo@example.com', 'startsAt': self.next_weekday() + 'T09:07:00Z'}),
                              'invalid_slot', 422)
        long = 'é' * 80
        r = service.create_booking({'name': long, 'email': ' JO@Example.com ', 'startsAt': self.first_free_slot(), 'notes': 'n' * 900})
        self.assertEqual(60, len(r['booking']['name']))
        self.assertEqual('jo@example.com', r['booking']['email'])
        self.assertEqual(500, len(r['booking']['notes']))

    def test_slots_are_weekdays_09_to_17_in_the_kit_time_zone_future_only_with_taken_ones_unavailable(self):
        self.travel_to(monday_06_utc())  # a Monday, 06:00 UTC
        self.set_env(KIT_TIMEZONE='America/New_York')
        monday = timeutil.local(timeutil.now_ms(), 'UTC').date()
        r = service.slots(monday.isoformat())
        self.assertEqual('America/New_York', r['timezone'])
        self.assertEqual(16, len(r['slots']))  # 30-minute visits, 09:00-17:00
        self.assertEqual(timeutil.iso(timeutil.zoned(monday.isoformat(), 9, 0, 'America/New_York')), r['slots'][0]['startsAt'])
        self.assertTrue(r['slots'][0]['startsAt'].endswith(':00.000Z'))
        self.assertEqual([], service.slots((monday + timedelta(days=5)).isoformat())['slots'])  # Saturday
        service.create_booking({'name': 'Jo', 'email': 'jo@example.com', 'startsAt': r['slots'][2]['startsAt']})
        self.assertFalse(service.slots(monday.isoformat())['slots'][2]['available'])
        res = self.get('/api/kit/slots?date=2026-02-31')
        self.assertEqual(422, res.status_code)
        self.assertEqual('invalid_date', res.json()['error'])

    def test_past_slots_of_today_are_not_offered(self):
        self.travel_to(monday_06_utc() + 4 * 3600_000)  # Monday 10:00 UTC
        today = timeutil.local(timeutil.now_ms(), 'UTC').date().isoformat()
        starts = [s['startsAt'] for s in service.slots(today)['slots']]
        self.assertEqual(timeutil.iso(timeutil.zoned(today, 10, 30, 'UTC')), starts[0])

    def test_one_to_one_kits_without_admit_join_any_time_in_demo_and_on_time_in_live_mode(self):
        self.use_case('booking')
        self.fake_demo()
        r = service.create_booking({'name': 'Priya Nair', 'email': 'priya@example.com', 'startsAt': self.first_free_slot()})
        self.assertTrue(service.join(r['booking']['id'], r['guestToken'])['join']['demo'])  # tomorrow, but demo skips the time check

        self.live_mode()
        self.fake_live()
        r = service.create_booking({'name': 'Sam Okafor', 'email': 'sam@example.com', 'startsAt': self.first_free_slot()})
        e = self.assert_kit_error(lambda: service.join(r['booking']['id'], r['guestToken']), 'too_early', 409)
        self.assertEqual(r['session']['startsAt'], e.extra['startsAt'])
        res = self.post(f"/api/kit/bookings/{r['booking']['id']}/join", {}, {'X-Booking-Token': r['guestToken']})
        self.assertEqual({'error': 'too_early', 'message': 'It is too early to join.', 'startsAt': r['session']['startsAt']}, res.json())
        self.travel_to(timeutil.ms(r['session']['startsAt']) - 5 * 60_000)
        join = service.join(r['booking']['id'], r['guestToken'])['join']
        self.assertEqual('live-jwt', join['jwt'])
        self.assertFalse(join['demo'])
        self.assertEqual('live-api-key', join['apiKey'])
        self.travel_to(timeutil.ms(r['session']['startsAt']) + 2 * 3600_000)
        self.assert_kit_error(lambda: service.join(r['booking']['id'], r['guestToken']), 'ended', 409)

    def test_queue_kits_need_no_time_and_email_is_optional(self):
        self.use_case('support')
        r = service.create_booking({'name': 'Lena', 'email': ''})
        self.assertEqual('waiting', r['booking']['status'])
        self.assertEqual('queue', r['session']['kind'])
        self.assert_kit_error(lambda: service.create_booking({'name': 'Lena', 'email': 'bad'}), 'invalid', 422)

    def test_cancelled_bookings_cannot_join_and_free_their_place(self):
        self.use_case('classroom')
        s = service.sessions()['sessions'][0]
        r = service.create_booking({'name': 'Lena', 'email': 'lena@example.com', 'sessionId': s['id']})
        Booking.objects.filter(id=r['booking']['id']).update(status='cancelled')
        self.assert_kit_error(lambda: service.join(r['booking']['id'], r['guestToken']), 'cancelled', 409)
        self.assertEqual(s['seatsLeft'], service.sessions()['sessions'][0]['seatsLeft'])

    def test_demo_sample_data_for_one_to_one_kits(self):
        o = service.overview()
        self.assertEqual(1, len(o['waiting']))
        self.assertEqual('Jordan Reyes', o['waiting'][0]['booking']['name'])
        self.assertEqual('jordan@example.com', o['waiting'][0]['booking']['email'])
        self.assertEqual(2, len(o['upcoming']))
        self.assertEqual('Telehealth', o['upcoming'][0]['session']['title'])
        self.assertEqual(0, timeutil.ms(o['upcoming'][0]['session']['startsAt']) % 300_000)  # rounded to 5 minutes
        service.ensure_seeded()
        self.assertEqual(2, Session.objects.count())  # only once

    def test_live_mode_adds_no_sample_data(self):
        self.live_mode()
        self.assertEqual([], service.overview()['upcoming'])
        self.assertEqual('live', service.overview()['mode'])

    def test_ended_scheduled_sessions_show_as_ended(self):
        self.travel_to(monday_06_utc())
        now = timeutil.now_ms()
        s = Session.objects.create(id='s_past', title='T', kind='slot', starts_at=timeutil.iso(now - 3600_000), duration_min=30, capacity=1,
                                   status='scheduled', created_at=timeutil.iso(now))
        self.assertEqual('ended', s.to_public()['status'])
