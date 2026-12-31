"""Conference UI Settings (ui_config) + Config Settings (config), layered as in contract/kit-api.md."""
from .. import conference as look
from .. import kitconfig as kit
from .base import KitTestCase


class ConferenceTests(KitTestCase):
    def test_starts_from_the_use_case_preset_with_the_theme_colours(self):
        self.use_case('classroom')
        s = look.settings()
        self.assertIn('whiteboard', s['toolbar'])
        self.assertIn('breakout-rooms', s['toolbar'])
        self.assertIn('ENABLE_BREAKOUT_ROOMS', s['meetingOptions'])
        ui = look.ui_config(s)
        colors = kit.theme()['colors']
        self.assertEqual(colors['primary'], ui['ACCENT1_COLOR'])
        self.assertEqual(colors['primary'], ui['BRAND_WATERMARK_BACKGROUND'])
        self.assertEqual(colors['dark'], ui['SECONDARY_COLOR'])
        self.assertEqual(colors['accent'], ui['ACCENT2_COLOR'])
        self.assertEqual('solid', ui['THEME_STYLE'])
        self.assertEqual(kit.app_name(), ui['APP_NAME'])
        self.assertEqual(s['toolbar'], ui['TOOLBAR_BUTTONS'])
        self.assertEqual('true', ui['applyMeetingSettings'])  # the meeting (and the mobile toolbar) applies the token's settings
        flags = look.feature_flags(s)
        self.assertTrue(flags['tile-view.enabled'])
        self.assertFalse(flags['invite.enabled'])
        # Only flags the mobile SDKs act on.
        self.assertEqual({'invite.enabled', 'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled', 'video-share.enabled',
                          'toolbox.enabled', 'prejoinpage.enabled', 'welcomepage.enabled'}, set(flags))
        self.assertFalse(flags['welcomepage.enabled'])
        self.assertTrue(flags['toolbox.enabled'])
        self.assertEqual('kit', s['configSource'])  # demo mode always sends the kit's Config Settings

    def test_lets_the_host_change_toolbar_colours_and_config_and_keeps_only_known_values(self):
        s = look.save_host_choice({
            'toolbar': ['microphone', 'chat', 'not-a-button', 'hangup', 7, None], 'themeColors': False,
            'config': {'prejoinPageEnabled': False, 'customResolution': '9999', 'startAudioMuted': 500, 'unknownOption': True},
        })
        self.assertEqual(['microphone', 'chat', 'hangup'], s['toolbar'])
        self.assertNotIn('ACCENT1_COLOR', look.ui_config(s))
        self.assertIs(False, s['config']['prejoinPageEnabled'])
        self.assertEqual(100, s['config']['startAudioMuted'])
        self.assertEqual('720', s['config']['customResolution'])  # an unknown resolution keeps the preset's
        self.assertNotIn('unknownOption', s['config'])
        self.assertFalse(look.feature_flags(s)['prejoinpage.enabled'])
        self.assertEqual(kit.use_case()['conference']['toolbar'], look.reset_host_choice()['toolbar'])

    def test_bad_choice_values_are_dropped_or_clamped(self):
        s = look.save_host_choice({'themeColors': 'no', 'configSource': 'other', 'config': {'startAudioMuted': 'abc', 'prejoinPageEnabled': 'true'}})
        self.assertTrue(s['themeColors'])
        self.assertEqual(0, s['config']['startAudioMuted'])
        self.assertIs(True, s['config']['prejoinPageEnabled'])
        s = look.save_host_choice({'toolbar': []})
        self.assertEqual([], s['toolbar'])  # the host may turn every button off
        self.assertFalse(look.feature_flags(s)['toolbox.enabled'])

    def test_sends_config_only_when_the_kit_uses_its_own_config_settings_in_live_mode(self):
        self.live_mode()
        self.assertEqual('account', look.settings()['configSource'])
        self.assertIsNone(look.config_for())
        look.save_host_choice({'configSource': 'kit'})
        self.assertIs(True, look.config_for()['prejoinPageEnabled'])

    def test_layers_kit_config_account_settings_then_studio_choices_then_the_host(self):
        self.live_mode()
        self.write_kit_config({'theme': 'clinic', 'useCase': 'telehealth', 'conference': {
            'account': {'ui': {'ACCENT1_COLOR': '#111111', 'APP_NAME': 'Account name', 'TOOLBAR_BUTTONS': ['microphone', 'camera']},
                        'config': {'startAudioMuted': 5, 'disableEmail': False}},
            'ui': {'ACCENT1_COLOR': '#222222'},
            'config': {'startAudioMuted': 7},
        }})
        s = look.settings()
        self.assertEqual('#222222', s['ui']['ACCENT1_COLOR'])  # Studio choice over the account snapshot over the theme
        self.assertEqual('Account name', s['ui']['APP_NAME'])
        self.assertEqual(['microphone', 'camera'], s['toolbar'])  # the account's toolbar over the preset
        self.assertNotIn('TOOLBAR_BUTTONS', s['ui'])
        self.assertEqual(7, s['config']['startAudioMuted'])
        self.assertIs(False, s['config']['disableEmail'])
        self.assertEqual('kit', s['configSource'])  # kit.config.json sets Config Settings
        look.save_host_choice({'toolbar': ['chat'], 'config': {'startAudioMuted': 9}, 'configSource': 'account'})
        s = look.settings()
        self.assertEqual(['chat'], s['toolbar'])
        self.assertEqual(9, s['config']['startAudioMuted'])
        self.assertIsNone(look.config_for(s))

    def test_theme_colours_can_be_turned_off_in_kit_config_and_https_logos_are_used(self):
        self.write_kit_config({'theme': 'my-brand', 'useCase': 'telehealth', 'brand': {'name': 'Acme', 'logo': 'https://example.com/l.png'},
                               'conference': {'themeColors': False}})
        s = look.settings()
        self.assertFalse(s['themeColors'])
        self.assertNotIn('ACCENT1_COLOR', s['ui'])
        self.assertEqual('https://example.com/l.png', s['ui']['DEFAULT_LOGO_URL'])
        self.assertEqual('Acme', s['ui']['APP_NAME'])
        self.write_kit_config({'theme': 'my-brand', 'useCase': 'telehealth', 'brand': {'name': 'Acme', 'logo': 'http://example.com/l.png'}})
        self.assertNotIn('DEFAULT_LOGO_URL', look.settings()['ui'])

    def test_white_label_preset_removes_meet_hour_branding(self):
        self.use_case('white-label')
        s = look.settings()
        self.assertEqual('false', s['ui']['SHOW_MEET_HOUR_WATERMARK'])
        self.assertEqual('true', s['ui']['SHOW_POWERED_BY'])
        self.assertEqual('true', s['ui']['HIDE_DEEP_LINKING_LOGO'])
        self.assertEqual('true', s['ui']['disablePrejoinFooter'])
        self.assertIs(False, s['config']['prejoinPageEnabled'])
        self.assertIn('ENABLE_EMBEED_MEETING', s['meetingOptions'])
        self.assertFalse(look.feature_flags(s)['prejoinpage.enabled'])

    def test_conference_endpoints_show_save_and_reset_the_host_choice(self):
        r = self.get('/api/kit/host/conference', self.host_headers())
        self.assertEqual(200, r.status_code)
        body = r.json()
        self.assertEqual(kit.use_case()['conference']['toolbar'], body['settings']['toolbar'])
        self.assertEqual('kit', body['settings']['configSource'])
        self.assertEqual('demo', body['mode'])
        self.assertEqual(len(kit.catalog()['conference']['toolbar']), len(body['toolbar']))
        self.assertEqual({'toolbar', 'ui', 'config', 'meetingOptions', 'themeColors', 'configSource'}, set(body['settings']))
        self.assertTrue({'key', 'kind', 'label'} <= set(body['configOptions'][0]))
        r = self.post('/api/kit/host/conference', {'toolbar': ['chat', 'bogus'], 'themeColors': False, 'config': {'customResolution': '1080'}}, self.host_headers())
        self.assertEqual(['chat'], r.json()['settings']['toolbar'])
        self.assertIs(False, r.json()['settings']['themeColors'])
        self.assertEqual('1080', r.json()['settings']['config']['customResolution'])
        r = self.post('/api/kit/host/conference/reset', {}, self.host_headers())
        self.assertEqual(kit.use_case()['conference']['toolbar'], r.json()['settings']['toolbar'])
        self.assertIs(True, r.json()['settings']['themeColors'])
