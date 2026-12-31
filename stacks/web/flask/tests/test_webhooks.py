"""Webhook receivers: Meet Hour (X-Signature) and Stripe (Stripe-Signature). Nothing is stored or changed without a good signature."""
import json

from conftest import book, host_login, token
from starterkit import meethour, payments, store, timeutil


def signed(body: dict, secret: str = 'demo-secret') -> tuple[bytes, dict]:
    raw = json.dumps(body).encode()
    return raw, {'X-Signature': meethour.sign(raw, secret), 'Content-Type': 'application/json'}


def test_a_signed_meet_hour_webhook_is_stored_and_join_meeting_marks_the_session_live(client):
    r = book(client)
    store.run('UPDATE sessions SET meeting_id = ? WHERE id = ?', 'MHR9', r['session']['id'])
    raw, headers = signed({'event_type': 'join_meeting', 'event_id': 'ev1', 'timestamp': 1, 'data': {'meeting_id': 'MHR9', 'name': 'Jordan'}})
    res = client.post('/api/webhooks/meethour', data=raw, headers=headers)
    assert res.status_code == 200 and res.get_json() == {'ok': True}
    assert store.one('SELECT status FROM sessions WHERE id = ?', r['session']['id'])['status'] == 'live'
    host_login(client)
    event = client.get('/api/kit/host/overview').get_json()['events'][0]
    assert event['id'] == 'ev1' and event['type'] == 'join_meeting' and event['meetingId'] == 'MHR9' and event['verified'] is True
    assert event['data'] == {'meeting_id': 'MHR9', 'name': 'Jordan'}


def test_a_bad_or_missing_signature_is_refused_and_nothing_is_stored(client):
    raw, _ = signed({'event_type': 'join_meeting'})
    for headers in ({'X-Signature': 'bad'}, {}, {'X-Signature': meethour.sign(raw, 'other-secret')}):
        res = client.post('/api/webhooks/meethour', data=raw, headers=headers)
        assert res.status_code == 401 and res.get_json()['error'] == 'bad_signature'
    assert store.rows('SELECT * FROM webhook_events') == []


def test_the_signature_is_checked_with_the_live_secret_and_case_does_not_matter(client, kit):
    kit.env(MEETHOUR_WEBHOOK_SECRET='whsec_meethour')
    raw, headers = signed({'event_type': 'exit_meeting', 'data': {'room': 'R1'}}, 'whsec_meethour')
    headers['X-Signature'] = headers['X-Signature'].upper()
    assert client.post('/api/webhooks/meethour', data=raw, headers=headers).status_code == 200
    assert store.one('SELECT meeting_id FROM webhook_events')['meeting_id'] == 'R1'
    raw, headers = signed({'event_type': 'x'})  # demo-secret no longer counts
    assert client.post('/api/webhooks/meethour', data=raw, headers=headers).status_code == 401


def test_a_signed_body_that_is_not_json_is_refused(client):
    raw = b'not json'
    res = client.post('/api/webhooks/meethour', data=raw, headers={'X-Signature': meethour.sign(raw, 'demo-secret')})
    assert res.status_code == 422


def test_the_host_sends_a_signed_test_webhook_to_the_kit(client):
    host_login(client)
    res = client.post('/api/kit/host/webhook-test')
    assert res.status_code == 200
    event = res.get_json()['event']
    assert event['type'] == 'test' and event['verified'] is True and event['data']['meeting_id'] == 'TEST'


def test_only_the_latest_200_events_are_kept(client):
    for i in range(205):
        raw, headers = signed({'event_type': 'test', 'event_id': f'e{i}'})
        client.post('/api/webhooks/meethour', data=raw, headers=headers)
    assert store.one('SELECT COUNT(*) AS n FROM webhook_events')['n'] == 200
    assert store.one('SELECT event_id FROM webhook_events ORDER BY seq DESC LIMIT 1')['event_id'] == 'e204'


# ---- Stripe ------------------------------------------------------------------------------------------------------------

def stripe_event(booking_id=None, order_id=None, payment_status='paid', kind='checkout.session.completed') -> bytes:
    meta = {k: v for k, v in (('booking_id', booking_id), ('order_id', order_id)) if v}
    return json.dumps({'type': kind, 'data': {'object': {'id': 'cs_test_1', 'payment_status': payment_status, 'metadata': meta}}}).encode()


def test_a_signed_stripe_checkout_marks_the_booking_paid(client, kit):
    kit.use_case('paid-sessions')
    kit.stripe()
    r = book(client)
    raw = stripe_event(booking_id=r['booking']['id'])
    res = client.post('/api/webhooks/stripe', data=raw, headers={'Stripe-Signature': payments.signature_header(raw, 'whsec_kit', timeutil.now_ms() // 1000)})
    assert res.status_code == 200 and res.get_json() == {'received': True}
    got = client.get(f"/api/kit/bookings/{r['booking']['id']}", headers=token(r)).get_json()['booking']
    assert got['paymentStatus'] == 'paid'


def test_stripe_webhooks_with_a_bad_old_or_missing_signature_change_nothing(client, kit):
    kit.use_case('paid-sessions')
    kit.stripe()
    r = book(client)
    raw = stripe_event(booking_id=r['booking']['id'])
    now = timeutil.now_ms() // 1000
    for header in ('t=1,v1=bad', payments.signature_header(raw, 'whsec_other', now), payments.signature_header(raw, 'whsec_kit', now - 301), None):
        res = client.post('/api/webhooks/stripe', data=raw, headers={'Stripe-Signature': header} if header else {})
        assert res.status_code == 400 and res.get_json()['error'] == 'bad_signature'
    assert store.one('SELECT payment_status FROM bookings WHERE id = ?', r['booking']['id'])['payment_status'] == 'unpaid'


def test_stripe_webhooks_need_the_webhook_secret(client, kit):
    raw = stripe_event(booking_id='b_1')
    res = client.post('/api/webhooks/stripe', data=raw, headers={'Stripe-Signature': payments.signature_header(raw, '', timeutil.now_ms() // 1000)})
    assert res.status_code == 400


def test_an_unpaid_checkout_leaves_it_unpaid_and_orders_are_marked_paid_too(client, kit):
    kit.use_case('live-shopping')
    kit.stripe()
    order = client.post('/api/kit/orders', json={'productId': 'p_1', 'name': 'Jordan', 'email': 'jordan@example.com'}).get_json()
    oid = order['order']['id']
    sig = lambda raw: {'Stripe-Signature': payments.signature_header(raw, 'whsec_kit', timeutil.now_ms() // 1000)}  # noqa: E731
    raw = stripe_event(order_id=oid, payment_status='unpaid')
    client.post('/api/webhooks/stripe', data=raw, headers=sig(raw))
    assert store.one('SELECT status FROM orders WHERE id = ?', oid)['status'] == 'unpaid'
    raw = stripe_event(order_id=oid)
    client.post('/api/webhooks/stripe', data=raw, headers=sig(raw))
    row = store.one('SELECT status, paid_at FROM orders WHERE id = ?', oid)
    assert row['status'] == 'paid' and row['paid_at']


def test_the_stripe_signature_check():
    raw = b'{"a":1}'
    assert payments.verify_signature(raw, payments.signature_header(raw, 'k', 1000), 'k', now=1100)
    assert payments.verify_signature(raw, f"t=1000,v1=bad,{payments.signature_header(raw, 'k', 1000).split(',')[1]}", 'k', now=1000)
    assert not payments.verify_signature(raw, payments.signature_header(raw, 'k', 1000), 'k', now=1301)
    assert not payments.verify_signature(raw, payments.signature_header(raw, 'k', 1000), '', now=1000)
    assert not payments.verify_signature(raw + b' ', payments.signature_header(raw, 'k', 1000), 'k', now=1000)
