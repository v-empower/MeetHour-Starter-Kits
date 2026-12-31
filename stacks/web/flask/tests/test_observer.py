"""The silent observer (contract › Silent observer): quality review only; the ghost toolbar; hidden in live mode, visible in demo."""
from conftest import book, claims, host_login
from starterkit.conference import GHOST_TOOLBAR


def test_use_cases_without_an_observer_answer_404(client):
    r = book(client)
    host_login(client)
    assert client.post(f"/api/kit/host/sessions/{r['session']['id']}/observe", json={}).status_code == 404
    assert client.get(f"/host/session/{r['session']['id']}/observe").status_code == 404


def test_no_observer_token_without_the_host_code(client, kit):
    kit.use_case('quality-review')
    r = book(client)
    assert client.post(f"/api/kit/host/sessions/{r['session']['id']}/observe", json={}).status_code == 401


def test_demo_the_observer_is_a_visible_guest_with_the_ghost_toolbar(client, kit, http):
    kit.use_case('quality-review')
    r = book(client)
    host_login(client)
    res = client.post(f"/api/kit/host/sessions/{r['session']['id']}/observe", json={'name': 'Supervisor'})
    assert res.status_code == 200
    j = res.get_json()['join']
    assert j['role'] == 'observer' and j['observerVisible'] is True and j['displayName'] == 'Supervisor (observer)'
    assert j['conference']['toolbar'] == GHOST_TOOLBAR
    assert j['conference']['config']['startWithAudioMuted'] is True and j['conference']['config']['startWithVideoMuted'] is True
    flags = j['conference']['featureFlags']
    assert flags['invite.enabled'] is False and flags['recording.enabled'] is False and flags['live-streaming.enabled'] is False
    assert claims(j['jwt'])['context']['user']['moderator'] is False
    sent = http.sent('demo/token')['json']
    assert sent['role'] == 'guest' and sent['ui_config']['TOOLBAR_BUTTONS'] == GHOST_TOOLBAR
    # The host still gets the use case's toolbar.
    host = client.post(f"/api/kit/host/sessions/{r['session']['id']}/join", json={}).get_json()['join']
    assert host['conference']['toolbar'] != GHOST_TOOLBAR and 'microphone' in host['conference']['toolbar']


def test_live_the_meeting_has_a_ghost_owner_and_the_observer_is_a_hidden_moderator(client, kit, http):
    code = kit.live()
    kit.use_case('quality-review')
    r = book(client)
    schedule = http.sent('/meeting/schedulemeeting')['json']
    assert schedule['ghost_owner'] == 1 and 'attend' not in schedule
    host_login(client, code)
    j = client.post(f"/api/kit/host/sessions/{r['session']['id']}/observe", json={}).get_json()['join']
    assert j['role'] == 'observer' and j['observerVisible'] is False and j['demo'] is False
    sent = http.sent('/getjwt')['json']
    assert sent['app_user_id'] == 'observer' and sent['app_user_email'] == 'owner@example.com'
    assert sent['role'] == 'moderator' and sent['is_host'] == 1 and 'contact_id' not in sent
    assert sent['ui_config']['TOOLBAR_BUTTONS'] == GHOST_TOOLBAR and sent['ui_config']['applyMeetingSettings'] == 'true'
    assert claims(j['jwt'])['context']['user']['moderator'] is True


def test_other_use_cases_schedule_without_a_ghost_owner(client, kit, http):
    kit.live()
    book(client)
    assert 'ghost_owner' not in http.sent('/meeting/schedulemeeting')['json']


def test_the_observe_page_shows_for_quality_review(client, kit):
    kit.use_case('quality-review')
    html = client.get('/host/session/s_1/observe').get_data(as_text=True)
    assert '"role": "observer"' in html and 'Observing' in html and 'feather-eye-off' in html
