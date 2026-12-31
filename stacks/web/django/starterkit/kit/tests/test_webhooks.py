"""POST /api/webhooks/meethour: X-Signature = hex HMAC-SHA256 of the raw body; nothing is stored without it."""
import hashlib
import hmac
import json

import requests

from .. import timeutil
from ..models import Session, WebhookEvent
from .base import KitTestCase


class WebhookTests(KitTestCase):
    def deliver(self, body: str | bytes, signature: str | None):
        headers = {'X-Signature': signature} if signature is not None else {}
        return self.post('/api/webhooks/meethour', raw=body, headers=headers)

    def test_accepts_only_correctly_signed_bodies(self):
        body = json.dumps({'event_type': 'join_meeting', 'event_id': 'e1', 'timestamp': 1767088800, 'data': {'meeting_id': 'X'}})
        r = self.deliver(body, 'bad')
        self.assertEqual(401, r.status_code)
        self.assertEqual('bad_signature', r.json()['error'])
        self.assertEqual(401, self.deliver(body, None).status_code)
        self.assertEqual(401, self.deliver(body, '').status_code)
        self.assertEqual(401, self.deliver(body, self.signature(body, 'another-secret')).status_code)
        self.assertEqual(0, WebhookEvent.objects.count())
        r = self.deliver(body, self.signature(body).upper())
        self.assertEqual(200, r.status_code)
        self.assertEqual({'ok': True}, r.json())
        event = WebhookEvent.objects.order_by('-seq').first().to_public()
        self.assertEqual({'id': 'e1', 'type': 'join_meeting', 'meetingId': 'X', 'verified': True, 'data': {'meeting_id': 'X'}},
                         {k: event[k] for k in ('id', 'type', 'meetingId', 'verified', 'data')})

    def test_the_signature_is_over_the_raw_body(self):
        body = '{"event_type":"exit_meeting","data":{"room":"R1"}}'
        reformatted = json.dumps(json.loads(body))  # same JSON, other bytes
        self.assertEqual(401, self.deliver(reformatted + '\n', self.signature(body)).status_code)
        self.assertEqual(200, self.deliver(body, self.signature(body)).status_code)
        self.assertEqual('R1', WebhookEvent.objects.first().meeting_id)
        self.assertEqual('exit_meeting', WebhookEvent.objects.first().type)

    def test_join_meeting_marks_the_matching_session_live(self):
        now = timeutil.now()
        Session.objects.create(id='s_live', title='T', kind='slot', starts_at=now, duration_min=30, capacity=1, status='scheduled', created_at=now,
                               meeting_id='MHR42')
        body = json.dumps({'event_type': 'join_meeting', 'event_id': 'e2', 'data': {'meeting_id': 'MHR42'}})
        self.assertEqual(200, self.deliver(body, self.signature(body)).status_code)
        self.assertEqual('live', Session.objects.get(id='s_live').status)

    def test_uses_meethour_webhook_secret_when_set_and_rejects_non_json(self):
        self.set_env(MEETHOUR_WEBHOOK_SECRET='whsec')
        body = json.dumps({'event_type': 'save_meeting_recording', 'data': {'meeting_id': 'M'}})
        self.assertEqual(401, self.deliver(body, self.signature(body)).status_code)
        self.assertEqual(200, self.deliver(body, self.signature(body, 'whsec')).status_code)
        r = self.deliver('not json', self.signature('not json', 'whsec'))
        self.assertEqual(422, r.status_code)
        self.assertEqual('invalid', r.json()['error'])
        event = WebhookEvent.objects.first().to_public()
        self.assertEqual('save_meeting_recording', event['type'])
        self.assertNotEqual('', event['id'])

    def test_non_ascii_and_non_utf8_signatures_and_bodies_are_refused(self):
        self.assertEqual(401, self.deliver(b'\xff\xfe', self.signature(b'\xff\xfe')).status_code)
        self.assertEqual(401, self.deliver('{}', 'é' * 64).status_code)

    def test_live_mode_without_a_webhook_secret_accepts_nothing(self):
        self.live_mode()
        body = '{"event_type":"test"}'
        self.assertEqual(401, self.deliver(body, self.signature(body)).status_code)
        self.assertEqual(401, self.deliver(body, hmac.new(b'', body.encode(), hashlib.sha256).hexdigest()).status_code)

    def test_keeps_the_latest_200_events(self):
        for i in range(1, 206):
            body = json.dumps({'event_type': 'exit_meeting', 'event_id': f'e{i}', 'data': {'meeting_id': 'M'}})
            self.assertEqual(200, self.deliver(body, self.signature(body)).status_code)
        self.assertEqual(200, WebhookEvent.objects.count())
        self.assertEqual('e6', WebhookEvent.objects.order_by('seq').first().event_id)
        events = self.get('/api/kit/host/overview', self.host_headers()).json()['events']
        self.assertEqual(20, len(events))
        self.assertEqual('e205', events[0]['id'])

    def test_send_a_test_webhook_signs_a_sample_event_and_posts_it_to_the_kits_own_receiver(self):
        def receiver(sent):
            # Hand the request to the kit's receiver exactly as it arrived.
            res = self.client.post('/api/webhooks/meethour', data=sent.body, content_type='application/json',
                                   headers={'X-Signature': sent.headers['X-Signature']})
            return res.status_code, res.content
        self.http.route('127.0.0.1', receiver)
        r = self.post('/api/kit/host/webhook-test', {}, {**self.host_headers(), 'Host': 'kit.example.com:18001'})
        self.assertEqual(200, r.status_code)
        event = r.json()['event']
        self.assertEqual('test', event['type'])
        self.assertEqual('TEST', event['meetingId'])
        self.assertTrue(event['verified'])
        sent = [s for s in self.http.sent if '127.0.0.1' in s.url][-1]
        # The server's own listening address, never the Host header the browser sent.
        self.assertEqual('http://127.0.0.1:80/api/webhooks/meethour', sent.url)
        self.assertEqual(hmac.new(b'demo-secret', sent.body.encode(), hashlib.sha256).hexdigest(), sent.headers['X-Signature'])

    def test_send_a_test_webhook_falls_back_to_the_receiver_when_the_server_cannot_reach_itself(self):
        def refuse(sent):
            raise requests.ConnectionError('refused')
        self.http.route('127.0.0.1', refuse)
        r = self.post('/api/kit/host/webhook-test', {}, self.host_headers())
        self.assertEqual(200, r.status_code)
        self.assertEqual('test', r.json()['event']['type'])
        self.assertEqual(1, WebhookEvent.objects.count())

    def test_send_a_test_webhook_fails_when_the_receiver_refuses(self):
        self.http.route('127.0.0.1', (401, {'error': 'bad_signature'}))
        r = self.post('/api/kit/host/webhook-test', {}, self.host_headers())
        self.assertEqual(502, r.status_code)
        self.assertEqual('webhook_failed', r.json()['error'])
