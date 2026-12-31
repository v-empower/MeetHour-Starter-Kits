"""Live mode: the Meet Hour API v1.2 calls and their bodies (contract › Meet Hour calls), with Meet Hour faked."""
import re

from conftest import book, claims, first_free_slot, host_login, token
from starterkit import conference, kitconfig, timeutil


def test_booking_schedules_the_meeting_and_the_host_joins_as_an_app_user_moderator(client, kit, http):
    code = kit.live()
    r = book(client)
    assert r['session']['hasMeeting'] is True
    s = http.sent('/meeting/schedulemeeting')
    assert s['url'] == 'https://api.meethour.io/api/v1.2/meeting/schedulemeeting' and s['headers']['Authorization'] == 'Bearer at'
    body = s['json']
    assert body['options'] == kitconfig.use_case()['conference']['meeting_options']
    assert re.fullmatch(r'\d{2}-\d{2}-\d{4}', body['meeting_date']) and re.fullmatch(r'\d{2}:\d{2}', body['meeting_time'])
    assert body['meeting_meridiem'] in ('AM', 'PM') and body['timezone'] == 'UTC'
    assert (body['duration_hr'], body['duration_min'], body['is_show_portal'], body['send_calendar_invite']) == (0, 30, 0, 0)
    assert body['meeting_name'] == 'Telehealth' and re.fullmatch(r'[A-Za-z0-9]{8}', body['passcode'])
    assert 'attend' not in body
    oauth = http.sent('/oauth/token')['json']
    assert oauth == {'grant_type': 'password', 'client_id': 'cid', 'client_secret': 'secret', 'username': 'owner@example.com', 'password': 'pw', 'scope': ''}

    host_login(client, code)
    host = client.post(f"/api/kit/host/sessions/{r['session']['id']}/join", json={}).get_json()['join']
    assert host['meetingId'] == 'MHR1' and host['passcode'] == 'pw' and host['apiKey'] == 'key' and host['demo'] is False
    assert host['joinUrl'] == f"https://meethour.io/MHR1?pcode=pw&mt={host['jwt']}"
    assert claims(host['jwt'])['context']['user']['moderator'] is True
    jwt = http.sent('/getjwt')['json']
    assert jwt['meeting_id'] == 'MHR1' and jwt['is_host'] == 1 and jwt['role'] == 'moderator'
    assert jwt['app_user_id'] == 'host' and jwt['app_user_name'] == kitconfig.use_case()['hostLabel'] and 'contact_id' not in jwt
    assert jwt['ui_config']['TOOLBAR_BUTTONS'] == kitconfig.use_case()['conference']['toolbar']
    assert jwt['ui_config']['applyMeetingSettings'] == 'true'
    assert 'config' not in jwt  # the account's Config Settings apply
    assert http.count('/oauth/token') == 1  # the access token is kept

    overview = client.get('/api/kit/host/overview').get_json()
    assert overview['mode'] == 'live' and any(u['session']['hasMeeting'] for u in overview['upcoming'])


def test_guests_are_participants_and_cannot_ask_for_more(client, kit, http):
    code = kit.live()
    r = book(client)
    host_login(client, code)
    client.post(f"/api/kit/host/bookings/{r['booking']['id']}/admit")
    res = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", json={'role': 'host', 'userId': 'host', 'is_host': 1}, headers=token(r))
    assert res.status_code == 200
    jwt = http.sent('/getjwt')['json']
    assert jwt['is_host'] == 0 and jwt['role'] == 'participant'
    assert jwt['app_user_id'] == f"guest-{r['booking']['id']}" and jwt['app_user_email'] == 'jordan@example.com'
    assert claims(res.get_json()['join']['jwt'])['context']['user']['moderator'] is False


def test_config_is_sent_when_the_host_picks_the_kits_config_settings(client, kit, http):
    code = kit.live()
    host_login(client, code)
    client.post('/api/kit/host/conference', json={'configSource': 'kit', 'config': {'customResolution': '1080'}})
    r = book(client)
    client.post(f"/api/kit/host/bookings/{r['booking']['id']}/admit")
    client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r))
    assert http.sent('/getjwt')['json']['config']['customResolution'] == '1080'


def test_live_joins_keep_to_the_time_window(client, kit):
    kit.live()
    kit.use_case('booking')  # no admit
    at = first_free_slot(client)
    r = book(client, startsAt=at)
    start = timeutil.ms(at)
    kit.now(start - 11 * 60_000)
    early = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r))
    assert early.status_code == 409 and early.get_json() == {'error': 'too_early', 'message': 'It is too early to join.', 'startsAt': at}
    kit.now(start - 9 * 60_000)
    assert client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).status_code == 200
    kit.now(start + 31 * 60_000)
    assert client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['error'] == 'ended'


def test_webinars_schedule_register_and_use_webinar_tokens(client, kit, http):
    code = kit.live()
    kit.use_case('webinar')
    host_login(client, code)
    created = client.post('/api/kit/host/sessions', json={'title': 'Launch', 'startsAt': '2030-03-04T15:00:00Z', 'durationMin': 90})
    assert created.status_code == 201 and created.get_json()['session']['hasMeeting'] is True
    w = http.sent('/webinar/schedule')['json']
    assert w == {'title': 'Launch', 'topic': 'Launch', 'startAt': '2030-03-04 15:00', 'endAt': '2030-03-04 16:30', 'timezone': 'UTC'}
    sid = created.get_json()['session']['id']
    r = book(client, sessionId=sid, name='Priya Nair Rao', email='priya@example.com')
    assert http.sent('/webinar/registrants/create')['json'] == {'meeting_id': 'WEB1', 'first_name': 'Priya', 'last_name': 'Nair Rao', 'email': 'priya@example.com'}
    kit.now(timeutil.ms('2030-03-04T14:55:00Z'))
    guest = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['join']
    sent = http.sent('/webinar/token')['json']
    assert sent == {'room': 'WEB1', 'role': 'visitor', 'name': 'Priya Nair Rao', 'email': 'priya@example.com', 'user_id': f"guest-{r['booking']['id']}"}
    assert claims(guest['jwt'])['context']['user']['moderator'] is False
    client.post(f'/api/kit/host/sessions/{sid}/join', json={})
    host = http.sent('/webinar/token')['json']
    assert host['role'] == 'moderator' and host['user_id'] == 'host' and 'email' not in host


def test_contacts_and_recordings_come_from_meet_hour(client, kit):
    code = kit.live()
    host_login(client, code)
    assert client.get('/api/kit/host/contacts').get_json() == {'contacts': [{'id': '7', 'name': 'Ada Lovelace', 'email': 'ada@example.com'}]}
    assert client.get('/api/kit/host/recordings').get_json() == {'recordings': [{'name': 'Visit', 'date': '2026-12-30', 'duration': '00:30:00', 'meetingId': 'MHR1'}]}


def test_a_missing_plan_feature_answers_plan_required(client, kit, http):
    kit.live()
    kit.use_case('town-hall')
    http.on('POST', '/webinar/schedule', (403, {'success': False, 'code': 1181, 'message': 'Upgrade your plan'}))
    sessions = client.get('/api/kit/sessions').get_json()['sessions']
    assert sessions == []  # live mode: no sample data
    code = 'letmein'
    host_login(client, code)
    res = client.post('/api/kit/host/sessions', json={'title': 'All hands', 'startsAt': '2030-03-04T15:00:00Z'})
    assert res.status_code == 402
    assert res.get_json() == {'error': 'plan_required', 'plan': 'webinar', 'message': 'This needs the Meet Hour Webinar plan.'}


def test_other_meet_hour_errors_answer_502_and_an_unreachable_meet_hour_too(client, kit, http):
    kit.live()
    http.on('POST', '/meeting/schedulemeeting', (422, {'success': False, 'message': 'Bad date', 'code': 1001}))
    res = client.post('/api/kit/bookings', json={'name': 'J', 'email': 'j@example.com', 'startsAt': first_free_slot(client)})
    assert res.status_code == 502 and res.get_json() == {'error': 'meethour', 'message': 'Bad date', 'code': 1001}
    http.routes = [r for r in http.routes if '/meeting/schedulemeeting' not in r[1]]
    res = client.post('/api/kit/bookings', json={'name': 'J', 'email': 'j@example.com', 'startsAt': first_free_slot(client)})
    assert res.status_code == 502 and res.get_json()['code'] == 'unreachable'


def test_the_schedule_date_parts_follow_the_kit_time_zone():
    from starterkit import meethour
    assert meethour.schedule_parts(timeutil.ms('2027-01-04T13:05:00Z'), 'UTC') == {'meeting_date': '04-01-2027', 'meeting_time': '01:05', 'meeting_meridiem': 'PM'}
    assert meethour.schedule_parts(timeutil.ms('2027-01-04T23:30:00Z'), 'Asia/Kolkata') == {'meeting_date': '05-01-2027', 'meeting_time': '05:00', 'meeting_meridiem': 'AM'}
    assert meethour.schedule_parts(timeutil.ms('2027-01-04T00:15:00Z'), 'UTC')['meeting_time'] == '12:15'


def test_the_demo_note_is_for_demo_mode_only(client, kit):
    assert 'nothing is scheduled ahead' in client.get('/visit/b_1/waiting').get_data(as_text=True)
    kit.live()
    assert 'nothing is scheduled ahead' not in client.get('/visit/b_1/waiting').get_data(as_text=True)


def test_the_conference_layers_reach_the_token(client, kit, http):
    code = kit.live()
    kit.config({'conference': {'ui': {'TOOLBAR_BUTTONS': ['microphone', 'hangup'], 'DISABLE_TOURS': 'false'}}})
    assert conference.settings()['toolbar'] == ['microphone', 'hangup']
    host_login(client, code)
    r = book(client)
    client.post(f"/api/kit/host/sessions/{r['session']['id']}/join", json={})
    ui = http.sent('/getjwt')['json']['ui_config']
    assert ui['TOOLBAR_BUTTONS'] == ['microphone', 'hangup'] and ui['DISABLE_TOURS'] == 'false'
