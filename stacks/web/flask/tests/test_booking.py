"""Booking rules for every flow (contract › Public endpoints), the waiting room and joining in demo mode."""
import hashlib

from conftest import book, claims, first_free_slot, host_login, token
from starterkit import store, timeutil

MONDAY_8AM = timeutil.parse('2027-01-04T08:00:00Z')


def test_slots_every_duration_from_9_to_17_on_weekdays_in_the_kit_time_zone(client, kit):
    kit.now(MONDAY_8AM)
    r = client.get('/api/kit/slots?date=2027-01-04').get_json()
    assert r['date'] == '2027-01-04' and r['timezone'] == 'UTC'
    assert r['slots'][0] == {'startsAt': '2027-01-04T09:00:00.000Z', 'available': True}
    assert r['slots'][-1]['startsAt'] == '2027-01-04T16:30:00.000Z'
    assert len(r['slots']) == 16  # telehealth: 30 minutes
    assert client.get('/api/kit/slots?date=2027-01-09').get_json()['slots'] == []  # Saturday
    kit.env(KIT_TIMEZONE='Europe/Berlin')
    kit.now(MONDAY_8AM - 2 * 3_600_000)
    assert client.get('/api/kit/slots?date=2027-01-04').get_json()['slots'][0]['startsAt'] == '2027-01-04T08:00:00.000Z'


def test_slots_are_future_only_and_a_bad_date_is_refused(client, kit):
    kit.now(timeutil.parse('2027-01-04T12:10:00Z'))
    slots = client.get('/api/kit/slots?date=2027-01-04').get_json()['slots']
    assert slots[0]['startsAt'] == '2027-01-04T12:30:00.000Z'
    for bad in ('2027-02-30', 'tomorrow', ''):
        r = client.get(f'/api/kit/slots?date={bad}')
        assert r.status_code == 422 and r.get_json()['error'] == 'invalid_date'


def test_a_slot_is_booked_once_and_only_a_free_time_can_be_booked(client):
    at = first_free_slot(client)
    r = book(client, startsAt=at)
    assert r['booking']['status'] == 'booked'
    assert r['session']['kind'] == 'slot' and r['session']['startsAt'] == at and r['session']['seatsLeft'] == 0
    again = client.post('/api/kit/bookings', json={'name': 'Sam', 'email': 'sam@example.com', 'startsAt': at})
    assert again.status_code == 409 and again.get_json()['error'] == 'taken'
    day = at[:10]
    assert {'startsAt': at, 'available': False} in client.get(f'/api/kit/slots?date={day}').get_json()['slots']
    odd = client.post('/api/kit/bookings', json={'name': 'Sam', 'email': 'sam@example.com', 'startsAt': at[:11] + '09:07:00.000Z'})
    assert odd.status_code == 422 and odd.get_json()['error'] == 'invalid_slot'


def test_name_and_email_are_checked(client):
    at = first_free_slot(client)
    for body, message in (({'email': 'a@example.com'}, 'name'), ({'name': 'A', 'email': 'nope'}, 'e-mail')):
        r = client.post('/api/kit/bookings', json={**body, 'startsAt': at})
        assert r.status_code == 422 and r.get_json()['error'] == 'invalid' and message in r.get_json()['message']
    assert client.post('/api/kit/bookings', data='not json', content_type='application/json').status_code == 422


def test_only_the_hash_of_the_guest_token_is_kept(client):
    r = book(client)
    assert len(r['guestToken']) >= 43 and set(r['guestToken']) <= set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_')
    row = store.one('SELECT * FROM bookings WHERE id = ?', r['booking']['id'])
    assert row['token_hash'] == hashlib.sha256(r['guestToken'].encode()).hexdigest()
    assert r['guestToken'] not in str(store.rows('SELECT * FROM bookings'))
    assert 'token_hash' not in r['booking'] and 'checkout_id' not in r['booking']


def test_free_bookings_have_no_amount_or_currency(client):
    b = book(client)['booking']
    assert b['paymentStatus'] == 'none' and b['amount'] is None and b['currency'] is None


def test_the_booking_is_read_with_its_token_only(client):
    r = book(client)
    bid = r['booking']['id']
    assert client.get(f'/api/kit/bookings/{bid}', headers={'X-Booking-Token': 'wrong'}).status_code == 404
    assert client.get(f'/api/kit/bookings/{bid}').status_code == 404
    got = client.get(f'/api/kit/bookings/{bid}', headers=token(r)).get_json()
    assert got['booking']['id'] == bid and got['session']['id'] == r['session']['id']


def test_group_sessions_have_seats_and_fill_up(client, kit):
    kit.use_case('classroom')
    sessions = client.get('/api/kit/sessions').get_json()['sessions']
    assert len(sessions) == 3 and sessions[0]['kind'] == 'group'
    assert [s['startsAt'] for s in sessions] == sorted(s['startsAt'] for s in sessions)
    host_login(client)
    small = client.post('/api/kit/host/sessions', json={'title': 'Small', 'startsAt': timeutil.iso(timeutil.now_ms() + 3_600_000), 'capacity': 1})
    assert small.status_code == 201
    sid = small.get_json()['session']['id']
    book(client, sessionId=sid)
    full = client.post('/api/kit/bookings', json={'name': 'Sam', 'email': 'sam@example.com', 'sessionId': sid})
    assert full.status_code == 409 and full.get_json()['error'] == 'full'
    gone = client.post('/api/kit/bookings', json={'name': 'Sam', 'email': 'sam@example.com', 'sessionId': 'nope'})
    assert gone.status_code == 404


def test_the_host_adds_classes_but_not_slots(client, kit):
    host_login(client)
    assert client.post('/api/kit/host/sessions', json={'title': 'x', 'startsAt': timeutil.iso(timeutil.now_ms() + 3_600_000)}).status_code == 422
    kit.use_case('webinar')
    bad = client.post('/api/kit/host/sessions', json={'title': '', 'startsAt': 'soon'})
    assert bad.status_code == 422
    ok = client.post('/api/kit/host/sessions', json={'title': 'Launch', 'startsAt': timeutil.iso(timeutil.now_ms() + 3_600_000), 'durationMin': 9999})
    assert ok.status_code == 201 and ok.get_json()['session']['durationMin'] == 480 and ok.get_json()['session']['kind'] == 'webinar'


def test_queue_bookings_wait_at_once_and_need_no_email(client, kit):
    kit.use_case('support')
    r = client.post('/api/kit/bookings', json={'name': 'Sam'})
    assert r.status_code == 201
    j = r.get_json()
    assert j['booking']['status'] == 'waiting' and j['session']['kind'] == 'queue'


def test_admit_use_cases_join_only_after_the_host_lets_them_in(client):
    r = book(client)
    bid = r['booking']['id']
    assert client.post(f'/api/kit/bookings/{bid}/checkin', headers=token(r)).get_json()['booking']['status'] == 'waiting'
    early = client.post(f'/api/kit/bookings/{bid}/join', headers=token(r))
    assert early.status_code == 409 and early.get_json()['error'] == 'not_admitted'
    host_login(client)
    assert client.post(f'/api/kit/host/bookings/{bid}/admit').get_json()['booking']['status'] == 'admitted'
    joined = client.post(f'/api/kit/bookings/{bid}/join', headers=token(r))
    assert joined.status_code == 200
    j = joined.get_json()['join']
    assert j['role'] == 'guest' and j['demo'] is True and j['displayName'] == 'Jordan Reyes'
    assert j['scriptUrl'] == 'https://api.meethour.io/libs/v2.4.6/external_api.min.js' and j['apiBase'] == 'https://api.meethour.io'
    assert j['joinUrl'] == f"https://meethour.io/{j['meetingId']}?mt={j['jwt']}"
    assert j['conference']['toolbar'] and 'featureFlags' in j['conference']
    assert client.get(f'/api/kit/bookings/{bid}', headers=token(r)).get_json()['booking']['status'] == 'joined'


def test_tokens_by_role_in_demo_mode(client, kit, http):
    kit.use_case('booking')  # no admit: guests join at once in demo mode
    r = book(client)
    guest = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['join']
    assert claims(guest['jwt'])['context']['user']['moderator'] is False
    assert http.sent('demo/token')['json']['role'] == 'guest'
    # No host token without the host code.
    assert client.post(f"/api/kit/host/sessions/{r['session']['id']}/join", json={}).status_code == 401
    host_login(client)
    host = client.post(f"/api/kit/host/sessions/{r['session']['id']}/join", json={'role': 'guest'}).get_json()['join']
    assert host['role'] == 'host' and claims(host['jwt'])['context']['user']['moderator'] is True
    assert host['meetingId'] == guest['meetingId']  # host and guests share the session's demo meeting
    sent = http.sent('demo/token')['json']
    assert sent['role'] == 'host' and sent['meeting_id'] == guest['meetingId']
    assert sent['ui_config']['applyMeetingSettings'] == 'true' and sent['ui_config']['TOOLBAR_BUTTONS'] == host['conference']['toolbar']


def test_an_ended_demo_meeting_is_replaced_by_a_new_one(client, kit, http):
    kit.use_case('booking')
    r = book(client)
    first = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['join']
    http.demo.meetings.clear()  # the portal forgot it (ended)
    store.run('UPDATE sessions SET demo_expires_at = ?', timeutil.iso(timeutil.now_ms() + 600_000))
    again = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['join']
    assert again['meetingId'] != first['meetingId']


def test_demo_unavailable_when_the_demo_service_cannot_be_reached(client, kit, http):
    kit.use_case('booking')
    http.on('POST', 'starter-kits/demo/token', (404, None))
    r = book(client)
    res = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r))
    assert res.status_code == 503 and res.get_json()['error'] == 'demo_unavailable'


def test_the_demo_meeting_runs_on_the_domain_the_demo_service_answers(client, kit, http):
    kit.use_case('booking')
    kit.env(MEETHOUR_CONFERENCE_DOMAIN='video.example.com')
    r = book(client)
    j = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['join']
    assert j['domain'] == 'meethour.io' and j['joinUrl'].startswith('https://meethour.io/')


def test_cancelled_and_unknown_bookings_cannot_join(client):
    r = book(client)
    store.run("UPDATE bookings SET status = 'cancelled'")
    res = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r))
    assert res.status_code == 409 and res.get_json()['error'] == 'cancelled'
    assert client.post('/api/kit/bookings/nope/join', headers=token(r)).status_code == 404


def test_demo_data_is_seeded_once(client, kit):
    kit.use_case('telehealth')
    host_login(client)
    o = client.get('/api/kit/host/overview').get_json()
    assert o['mode'] == 'demo' and len(o['upcoming']) == 2 and len(o['waiting']) == 1
    assert len(client.get('/api/kit/host/overview').get_json()['upcoming']) == 2
