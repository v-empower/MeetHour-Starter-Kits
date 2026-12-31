"""Meeting look and behaviour (contract › Conference UI Settings + Config Settings): the layers and the host's Meeting settings."""
from conftest import book, host_login, token
from starterkit import conference, kitconfig


def test_the_use_case_preset_with_the_theme_colours(kit):
    kit.theme('legal')
    s = conference.settings()
    preset = kitconfig.use_case()['conference']
    colors = kitconfig.theme()['colors']
    assert s['toolbar'] == preset['toolbar'] and s['meetingOptions'] == preset['meeting_options']
    assert s['ui']['APP_NAME'] == kitconfig.app_name() and s['ui']['ACCENT1_COLOR'] == colors['primary']
    assert s['ui']['SECONDARY_COLOR'] == colors['dark'] and s['ui']['ACCENT2_COLOR'] == colors['accent']
    assert 'TOOLBAR_BUTTONS' not in s['ui'] and s['configSource'] == 'kit' and s['themeColors'] is True
    ui = conference.ui_config(s)
    assert ui['applyMeetingSettings'] == 'true' and ui['TOOLBAR_BUTTONS'] == preset['toolbar']


def test_kit_config_layers_over_the_preset(kit):
    kit.config({'conference': {'account': {'ui': {'TOOLBAR_BUTTONS': ['chat'], 'DEFAULT_BACKGROUND': '#000000'}, 'config': {'startAudioMuted': 3}},
                               'ui': {'DEFAULT_BACKGROUND': '#111111'}, 'config': {'customResolution': '1080'}, 'themeColors': False}})
    s = conference.settings()
    assert s['toolbar'] == ['chat'] and s['ui']['DEFAULT_BACKGROUND'] == '#111111' and 'ACCENT1_COLOR' not in s['ui']
    assert s['config']['startAudioMuted'] == 3 and s['config']['customResolution'] == '1080'


def test_live_mode_uses_the_accounts_config_settings_unless_the_kit_has_its_own(kit):
    kit.live()
    assert conference.settings()['configSource'] == 'account' and conference.config_for() is None
    kit.config({'conference': {'config': {'customResolution': '1080'}}})
    assert conference.settings()['configSource'] == 'kit' and conference.config_for()['customResolution'] == '1080'


def test_the_host_saves_meeting_settings_and_unknown_values_are_dropped(client):
    host_login(client)
    got = client.get('/api/kit/host/conference').get_json()
    assert len(got['toolbar']) > 40 and got['configOptions'] and got['mode'] == 'demo'
    assert got['settings']['toolbar'] == kitconfig.use_case()['conference']['toolbar']
    saved = client.post('/api/kit/host/conference', json={
        'toolbar': ['microphone', 'camera', 'nope', 7, 'hangup'], 'themeColors': False, 'configSource': 'nonsense',
        'config': {'prejoinPageEnabled': 'true', 'startAudioMuted': 9999, 'customResolution': '4320', 'notAnOption': 1}}).get_json()['settings']
    assert saved['toolbar'] == ['microphone', 'camera', 'hangup'] and saved['themeColors'] is False
    assert saved['config']['prejoinPageEnabled'] is True and 'notAnOption' not in saved['config']
    option = next(o for o in kitconfig.catalog()['conference']['configOptions'] if o['key'] == 'startAudioMuted')
    assert saved['config']['startAudioMuted'] == option.get('max', 100)
    assert saved['config'].get('customResolution') == kitconfig.use_case()['conference']['config'].get('customResolution')
    reset = client.post('/api/kit/host/conference/reset').get_json()['settings']
    assert reset['toolbar'] == kitconfig.use_case()['conference']['toolbar'] and reset['themeColors'] is True


def test_the_host_choice_reaches_every_join(client, kit):
    kit.use_case('booking')
    host_login(client)
    client.post('/api/kit/host/conference', json={'toolbar': ['microphone', 'hangup', 'tileview', 'invite'], 'config': {'prejoinPageEnabled': False}})
    r = book(client)
    j = client.post(f"/api/kit/bookings/{r['booking']['id']}/join", headers=token(r)).get_json()['join']
    assert j['conference']['toolbar'] == ['microphone', 'hangup', 'tileview', 'invite']
    assert j['conference']['config']['prejoinPageEnabled'] is False
    assert j['conference']['featureFlags'] == {
        'invite.enabled': True, 'recording.enabled': False, 'live-streaming.enabled': False, 'tile-view.enabled': True,
        'video-share.enabled': False, 'toolbox.enabled': True, 'prejoinpage.enabled': False, 'welcomepage.enabled': False}


def test_white_label_turns_off_meet_hour_branding(client, kit):
    kit.use_case('white-label')
    s = conference.settings()
    assert s['ui']['SHOW_MEET_HOUR_WATERMARK'] == 'false' and s['ui']['SHOW_POWERED_BY'] == 'true' and s['ui']['HIDE_DEEP_LINKING_LOGO'] == 'true'
    assert s['config']['prejoinPageEnabled'] is False and 'ENABLE_EMBEED_MEETING' in s['meetingOptions']
    assert 'Video meetings by' not in client.get('/').get_data(as_text=True)
    kit.use_case('telehealth')
    assert 'Video meetings by' in client.get('/').get_data(as_text=True)


def test_the_brand_logo_goes_into_the_meeting(kit):
    kit.theme('my-brand')
    kit.env(KIT_BRAND_NAME='Acme', KIT_BRAND_LOGO_URL='https://cdn.example/logo.png')
    ui = conference.settings()['ui']
    assert ui['APP_NAME'] == 'Acme' and ui['DEFAULT_LOGO_URL'] == 'https://cdn.example/logo.png'
