"""The silent observer (quality review): POST /api/kit/host/sessions/{id}/observe."""
from .. import service
from ..models import Session
from .base import KitTestCase

GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality']


class ObserverTests(KitTestCase):
    def setUp(self):
        super().setUp()
        self.use_case('quality-review')

    def session_id(self) -> str:
        return service.overview()['upcoming'][0]['session']['id']

    def test_demo_observer_joins_visibly_with_the_ghost_toolbar(self):
        self.fake_demo()
        sid = self.session_id()
        r = self.post(f'/api/kit/host/sessions/{sid}/observe', {'name': 'Supervisor'}, self.host_headers())
        self.assertEqual(200, r.status_code)
        join = r.json()['join']
        self.assertEqual('observer', join['role'])
        self.assertIs(True, join['observerVisible'])
        self.assertEqual(GHOST, join['conference']['toolbar'])
        self.assertEqual('Supervisor', join['displayName'])
        self.assertFalse(join['conference']['featureFlags']['invite.enabled'])
        self.assertFalse(join['conference']['featureFlags']['recording.enabled'])
        sent = self.sent('demo/token')
        self.assertEqual(('guest', 'Supervisor (observer)'), (sent['role'], sent['name']))
        self.assertEqual(GHOST, sent['ui_config']['TOOLBAR_BUTTONS'])
        self.assertEqual('scheduled', Session.objects.get(id=sid).status)  # observing does not start the session

    def test_the_default_name_and_the_same_demo_meeting_as_the_host(self):
        self.fake_demo()
        sid = self.session_id()
        host = service.host_join(sid)['join']
        observer = service.observe(sid)['join']
        self.assertEqual(host['meetingId'], observer['meetingId'])
        self.assertEqual('Quality reviewer', observer['displayName'])
        self.assertEqual('Quality reviewer (observer)', self.sent('demo/token')['name'])

    def test_use_cases_without_an_observer_answer_404(self):
        self.use_case('telehealth')
        r = self.post(f'/api/kit/host/sessions/{self.session_id()}/observe', {}, self.host_headers())
        self.assertEqual(404, r.status_code)
        self.assertEqual('not_found', r.json()['error'])

    def test_unknown_sessions_answer_404(self):
        self.assertEqual(404, self.post('/api/kit/host/sessions/s_nope/observe', {}, self.host_headers()).status_code)

    def test_live_mode_schedules_with_ghost_owner_and_issues_the_owners_token(self):
        self.live_mode()
        self.fake_live()
        r = service.create_booking({'name': 'Jordan', 'email': 'jordan@example.com', 'startsAt': self.first_free_slot()})
        schedule = self.sent('schedulemeeting')
        self.assertEqual(1, schedule['ghost_owner'])
        self.assertNotIn('attend', schedule)
        join = self.post(f"/api/kit/host/sessions/{r['session']['id']}/observe", {'name': 'QA lead'}, self.host_headers()).json()['join']
        self.assertEqual(('observer', False, 'live-jwt', GHOST), (join['role'], join['observerVisible'], join['jwt'], join['conference']['toolbar']))
        jwt = self.sent('getjwt')
        self.assertEqual({'meeting_id': 'MHR1', 'app_user_id': 'observer', 'app_user_name': 'QA lead', 'app_user_email': 'u', 'is_host': 1, 'role': 'moderator'},
                         {k: jwt[k] for k in ('meeting_id', 'app_user_id', 'app_user_name', 'app_user_email', 'is_host', 'role')})
        self.assertEqual(GHOST, jwt['ui_config']['TOOLBAR_BUTTONS'])
        self.assertNotIn('contact_id', jwt)
