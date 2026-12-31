"""Live mode: the Meet Hour API v1.2 calls and their payloads (contract/kit-api.md › Meet Hour calls)."""
import io
from contextlib import redirect_stdout

from .. import conference as look
from .. import kitconfig as kit
from .. import meethour, service, timeutil
from .base import KitTestCase


class LiveModeTests(KitTestCase):
    def setUp(self):
        super().setUp()
        self.live_mode()

    def test_schedules_the_meeting_with_the_use_case_options_and_sends_ui_config_to_generate_jwt(self):
        self.fake_live()
        booking = service.create_booking({'name': 'Jordan Reyes', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})['booking']
        schedule = self.sent('schedulemeeting')
        self.assertEqual(kit.use_case()['conference']['meeting_options'], schedule['options'])
        self.assertRegex(schedule['meeting_date'], r'^\d{2}-\d{2}-\d{4}$')
        self.assertRegex(schedule['meeting_time'], r'^\d{2}:\d{2}$')
        self.assertIn(schedule['meeting_meridiem'], ['AM', 'PM'])
        self.assertEqual('UTC', schedule['timezone'])
        self.assertEqual(0, schedule['duration_hr'])
        self.assertEqual(30, schedule['duration_min'])
        self.assertEqual(0, schedule['is_show_portal'])
        self.assertEqual(0, schedule['send_calendar_invite'])
        self.assertEqual('Telehealth', schedule['meeting_name'])
        self.assertRegex(schedule['passcode'], r'^[A-Za-z0-9]{8}$')
        self.assertNotIn('attend', schedule)
        self.assertNotIn('ghost_owner', schedule)
        self.assertNotIn('default_recording_storage', schedule)

        host = service.host_join(booking['sessionId'])['join']
        self.assertEqual('live-jwt', host['jwt'])
        self.assertEqual('MHR1', host['meetingId'])
        self.assertEqual('pw', host['passcode'])
        self.assertEqual('live-api-key', host['apiKey'])
        self.assertEqual('https://meethour.io/MHR1?pcode=pw&mt=live-jwt', host['joinUrl'])
        jwt = self.sent('getjwt')
        self.assertEqual({'meeting_id': 'MHR1', 'app_user_id': 'host', 'app_user_name': 'Clinician', 'app_user_email': '', 'is_host': 1,
                          'role': 'moderator'}, {k: jwt[k] for k in ('meeting_id', 'app_user_id', 'app_user_name', 'app_user_email', 'is_host', 'role')})
        self.assertNotIn('contact_id', jwt)
        self.assertEqual(kit.use_case()['conference']['toolbar'], jwt['ui_config']['TOOLBAR_BUTTONS'])
        self.assertEqual('true', jwt['ui_config']['applyMeetingSettings'])
        self.assertNotIn('config', jwt)  # the account's Config Settings apply
        getjwt = [s for s in self.http.sent if 'getjwt' in s.url][-1]
        self.assertEqual('Bearer at', getjwt.headers['Authorization'])

    def test_sends_config_to_generate_jwt_when_the_host_picks_the_kits_config_settings(self):
        self.fake_live()
        look.save_host_choice({'configSource': 'kit', 'config': {'customResolution': '1080'}})
        r = service.create_booking({'name': 'Jordan Reyes', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})
        service.admit(r['booking']['id'])
        service.join(r['booking']['id'], r['guestToken'])
        jwt = self.sent('getjwt')
        self.assertEqual('1080', jwt['config']['customResolution'])
        self.assertEqual(0, jwt['is_host'])
        self.assertEqual(f"guest-{r['booking']['id']}", jwt['app_user_id'])
        self.assertEqual('jordan@example.com', jwt['app_user_email'])
        self.assertEqual('participant', jwt['role'])

    def test_people_join_as_app_users_with_no_contact_and_guests_cannot_ask_for_moderator(self):
        self.fake_live()
        r = service.create_booking({'name': 'Priya Nair', 'email': 'priya@example.com', 'startsAt': self.first_free_slot()})
        service.admit(r['booking']['id'])
        # A guest asking the API for the host role or another id gets neither: both come from the booking.
        res = self.post(f"/api/kit/bookings/{r['booking']['id']}/join", {'role': 'host', 'userId': 'host', 'is_host': 1},
                        {'X-Booking-Token': r['guestToken']})
        self.assertEqual(200, res.status_code)
        jwt = self.sent('getjwt')
        self.assertEqual(0, jwt['is_host'])
        self.assertEqual('participant', jwt['role'])
        self.assertEqual(f"guest-{r['booking']['id']}", jwt['app_user_id'])
        self.assertFalse(any('addcontact' in s.url for s in self.http.sent))

    def test_keeps_the_access_token_until_it_expires(self):
        self.fake_live()
        meethour.access_token()
        meethour.access_token()
        self.assertEqual(1, self.sent_count('oauth/token'))
        # The Meet Hour SDK's login body: the contract's password grant.
        self.assertEqual({'grant_type': 'password', 'client_id': 'id', 'client_secret': 's', 'username': 'u', 'password': 'p'},
                         self.sent('oauth/token'))
        self.assertEqual('https://api.meethour.test/oauth/token', [s for s in self.http.sent if 'oauth' in s.url][0].url)

    def test_a_refused_sign_in_is_a_clear_meethour_error(self):
        self.http.route('oauth/token', (401, {'error': 'invalid_grant', 'message': 'The user credentials were incorrect.'}))
        # The SDK prints the HTTP error and gives nothing back.
        with redirect_stdout(io.StringIO()), self.assertLogs('starterkit.kit.api', 'WARNING'):
            r = self.post('/api/kit/bookings', {'name': 'Jordan', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})
        self.assertEqual(502, r.status_code)
        self.assertEqual('meethour', r.json()['error'])
        self.assertIn('MEETHOUR_CLIENT_ID', r.json()['message'])

    def test_schedule_parts_in_the_kit_time_zone(self):
        ms = timeutil.parse('2026-12-30T23:30:00Z')
        self.assertEqual({'meeting_date': '30-12-2026', 'meeting_time': '11:30', 'meeting_meridiem': 'PM'}, meethour.schedule_parts(ms, 'UTC'))
        self.assertEqual({'meeting_date': '31-12-2026', 'meeting_time': '12:30', 'meeting_meridiem': 'AM'}, meethour.schedule_parts(ms, 'Europe/Berlin'))
        self.assertEqual({'meeting_date': '31-12-2026', 'meeting_time': '05:00', 'meeting_meridiem': 'AM'}, meethour.schedule_parts(ms, 'Asia/Kolkata'))
        noon = timeutil.parse('2026-12-30T12:05:00Z')
        self.assertEqual({'meeting_date': '30-12-2026', 'meeting_time': '12:05', 'meeting_meridiem': 'PM'}, meethour.schedule_parts(noon, 'UTC'))

    def test_webinars_schedule_register_and_join_with_webinar_tokens(self):
        self.use_case('webinar')
        self.fake_live()
        self.http.route('api/v1.2/webinar/schedule', (200, {'success': True, 'room': 'WEB1'}))
        self.http.route('api/v1.2/webinar/registrants/create', (200, {'success': True}))
        self.http.route('api/v1.2/webinar/token', (200, {'success': True, 'jwt': 'webinar-jwt'}))
        start_ms = (timeutil.now_ms() // 3600_000 + 24) * 3600_000
        r = self.post('/api/kit/host/sessions', {'title': 'Launch day', 'startsAt': timeutil.iso(start_ms), 'durationMin': 90, 'capacity': 200},
                      self.host_headers())
        self.assertEqual(201, r.status_code)
        session = r.json()['session']
        self.assertTrue(session['hasMeeting'])
        schedule = self.sent('webinar/schedule')
        self.assertEqual('Launch day', schedule['title'])
        self.assertEqual(timeutil.local(start_ms, 'UTC').strftime('%Y-%m-%d %H:%M'), schedule['startAt'])
        self.assertEqual(timeutil.local(start_ms + 90 * 60_000, 'UTC').strftime('%Y-%m-%d %H:%M'), schedule['endAt'])
        self.assertEqual('UTC', schedule['timezone'])

        b = service.create_booking({'name': 'Priya Nair Rao', 'email': 'priya@example.com', 'sessionId': session['id']})
        self.assertEqual({'meeting_id': 'WEB1', 'first_name': 'Priya', 'last_name': 'Nair Rao', 'email': 'priya@example.com'},
                         self.sent('registrants/create'))
        service.host_join(session['id'])
        self.assertEqual({'room': 'WEB1', 'role': 'moderator', 'name': 'Organiser', 'user_id': 'host'}, self.sent('webinar/token'))
        self.travel_to(start_ms)
        join = service.join(b['booking']['id'], b['guestToken'])['join']
        self.assertEqual('webinar-jwt', join['jwt'])
        self.assertEqual({'room': 'WEB1', 'role': 'visitor', 'name': 'Priya Nair Rao', 'email': 'priya@example.com',
                          'user_id': f"guest-{b['booking']['id']}"}, self.sent('webinar/token'))

    def test_contacts_and_recordings_come_from_meet_hour(self):
        self.fake_live()
        self.http.route('api/v1.2/customer/contacts', (200, {'success': True, 'contacts': [
            {'id': 7, 'first_name': 'Ada', 'last_name': 'Lovelace', 'email': 'ada@example.com'},
            {'id': 8, 'first_name': 'Solo', 'last_name': None, 'email': 's@example.com'}]}))
        self.http.route('api/v1.2/customer/videorecordinglist', (200, {'success': True, 'meethour_recordings': [
            {'recording_name': 'Class 1', 'recording_date': '2026-12-29', 'duration': '00:45:00', 'meeting_id': 'MHR1'}],
            'dropbox_recordings': [{'name': 'Backup'}], 'total': 2}))
        self.assertEqual({'contacts': [{'id': '7', 'name': 'Ada Lovelace', 'email': 'ada@example.com'}, {'id': '8', 'name': 'Solo', 'email': 's@example.com'}]},
                         self.get('/api/kit/host/contacts', self.host_headers()).json())
        self.assertEqual({'limit': 50, 'page': 1}, self.sent('customer/contacts'))
        self.assertEqual({'recordings': [{'name': 'Class 1', 'date': '2026-12-29', 'duration': '00:45:00', 'meetingId': 'MHR1'},
                                         {'name': 'Backup', 'date': '', 'duration': '', 'meetingId': ''}]},
                         self.get('/api/kit/host/recordings', self.host_headers()).json())
        self.assertEqual({'limit': 20, 'page': 1}, self.sent('videorecordinglist'))

    def test_meet_hour_errors_answer_502_meethour(self):
        self.fake_live()
        self.http.route('schedulemeeting', (200, {'success': False, 'message': 'Your plan does not allow this.', 'code': 403}))
        with self.assertLogs('starterkit.kit.api', 'WARNING') as logged:
            r = self.post('/api/kit/bookings', {'name': 'Jordan', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})
        self.assertIn('Your plan does not allow this.', logged.output[0])
        self.assertEqual(502, r.status_code)
        self.assertEqual({'error': 'meethour', 'message': 'Your plan does not allow this.', 'code': 403}, r.json())

    def test_a_missing_plan_feature_answers_402_plan_required(self):
        self.use_case('webinar')
        self.fake_live()
        self.http.route('webinar/schedule', (403, {'success': False, 'code': 1181, 'message': 'Upgrade your plan.'}))
        start = timeutil.iso(timeutil.now_ms() + 86_400_000)
        r = self.post('/api/kit/host/sessions', {'title': 'Launch', 'startsAt': start}, self.host_headers())
        self.assertEqual(402, r.status_code)
        self.assertEqual({'error': 'plan_required', 'plan': 'webinar', 'message': 'This needs the Meet Hour Webinar plan.'}, r.json())

    def test_the_host_code_is_required_in_live_mode(self):
        self.set_env(HOST_ACCESS_CODE='')
        self.assertEqual(401, self.post('/api/kit/host/login', {'code': ''}).status_code)
        c = self.get('/api/kit/config').json()
        self.assertIsNone(c['hostCodeHint'])
        self.assertEqual('live', c['mode'])

    def test_the_kits_own_meetings_last_until_their_end(self):
        self.fake_live()
        r = service.create_booking({'name': 'Jordan', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})
        join = service.host_join(r['session']['id'])['join']
        self.assertEqual(timeutil.iso(timeutil.ms(r['session']['startsAt']) + 30 * 60_000), join['expiresAt'])
        self.assertFalse(join['demo'])
