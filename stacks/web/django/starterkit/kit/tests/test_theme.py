"""Themes: the 22 dashboard themes, the colour tokens (the same as the other kit stacks), my-brand and the kit folder's .env."""
import json
import os
from pathlib import Path

from starterkit import envfile

from .. import kitconfig as kit
from .. import theme
from .base import KitTestCase

FIXTURE = Path(__file__).parent / 'fixtures' / 'theme-tokens.json'


class ThemeTests(KitTestCase):
    def test_reads_all_22_dashboard_themes(self):
        self.assertEqual(22, len(kit.catalog()['themes']))
        self.assertEqual('clinic', kit.theme()['key'])

    def test_keeps_buttons_and_text_readable_in_every_theme_light_and_dark(self):
        for t in kit.catalog()['themes']:
            tokens = theme.tokens(t)
            light, dark = tokens['light'], tokens['dark']
            self.assertGreaterEqual(theme.contrast(light['--primary'], light['--on-primary']), 4.5, t['key'])
            self.assertGreaterEqual(theme.contrast(light['--text'], light['--bg']), 7, t['key'])
            self.assertGreaterEqual(theme.contrast(dark['--text'], dark['--bg']), 7, t['key'])
            self.assertGreaterEqual(theme.contrast(light['--band-text'], light['--band-bg']), 4.5, t['key'])
            self.assertGreaterEqual(theme.contrast(light['--link'], light['--bg']), 4.5, t['key'])

    def test_computes_the_same_tokens_as_the_other_kit_stacks(self):
        # fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
        expected = json.loads(FIXTURE.read_text())
        for t in kit.catalog()['themes']:
            self.assertEqual(expected[t['key']], theme.tokens(t), t['key'])

    def test_colour_maths(self):
        self.assertEqual([255, 136, 0], theme.hex_to_rgb('#f80'))
        self.assertEqual([0, 0, 0], theme.hex_to_rgb('nothing'))
        self.assertEqual('#808080', theme.mix('#000000', '#ffffff', 0.5))
        self.assertAlmostEqual(21.0, theme.contrast('#000000', '#ffffff'), places=3)
        self.assertGreaterEqual(theme.contrast(theme.readable_on('#ffcc00', '#ffffff'), '#ffffff'), 4.5)
        self.assertEqual('#000000', theme.safe('red;}</style>'))

    def test_kit_theme_overrides_kit_config_and_unknown_keys_fall_back_to_clinic(self):
        self.theme('legal')
        self.assertEqual('legal', kit.theme()['key'])
        self.theme('no-such-theme')
        self.assertEqual('clinic', kit.theme()['key'])

    def test_use_case_comes_from_kit_use_case_then_kit_config_then_the_theme_default(self):
        self.write_kit_config({'theme': 'education'})
        self.assertEqual('classroom', kit.use_case()['key'])
        self.write_kit_config({'theme': 'education', 'useCase': 'webinar'})
        self.assertEqual('webinar', kit.use_case()['key'])
        self.use_case('booking')
        self.assertEqual('booking', kit.use_case()['key'])
        self.use_case('no-such-use-case')
        self.assertEqual('telehealth', kit.use_case()['key'])

    def test_my_brand_kits_use_the_brand_over_the_corporate_theme(self):
        self.write_kit_config({'theme': 'my-brand', 'useCase': 'telehealth', 'brand': {
            'name': 'Acme Care', 'logo': 'https://example.com/logo.png', 'colors': {'primary': '#7c3aed'},
            'texts': {'text1': 'Care from home', 'text2': ''},
        }})
        t = kit.theme()
        self.assertEqual('my-brand', t['key'])
        self.assertEqual('#7c3aed', t['colors']['primary'])
        self.assertTrue(t['colors']['dark'])
        self.assertEqual('Care from home', t['texts']['text1'])
        self.assertNotEqual('', t['texts']['text2'])
        self.assertEqual('Acme Care', kit.app_name())

    def test_my_brand_from_the_environment_over_the_corporate_theme(self):
        self.theme('my-brand')
        self.set_env(KIT_BRAND_NAME='Bright Dental', KIT_BRAND_PRIMARY=' #0EA5E9 ', KIT_BRAND_ACCENT='#f59e0b',
                     KIT_BRAND_LOGO_URL='https://example.com/bright.svg')
        corporate = next(t for t in kit.catalog()['themes'] if t['key'] == 'corporate')
        t = kit.theme()
        self.assertEqual('Bright Dental', t['name'])
        self.assertEqual('Bright Dental', kit.app_name())
        # dark = primary x 0.45 per channel: 0e a5 e9 -> 06 4a 69
        self.assertEqual({'primary': '#0ea5e9', 'primary_hover': '#0ea5e9', 'dark': '#064a69', 'accent': '#f59e0b', 'on_primary': '#ffffff'}, t['colors'])
        self.assertEqual('https://example.com/bright.svg', t['logo'])
        self.assertEqual(corporate['texts'], t['texts'])
        self.assertEqual(corporate['photo'], t['photo'])
        self.assertEqual(corporate['featureIcons'], t['featureIcons'])
        self.assertGreaterEqual(theme.contrast(theme.tokens(t)['light']['--primary'], '#ffffff'), 4.5)

        c = self.get('/api/kit/config').json()
        self.assertEqual('my-brand', c['theme']['key'])
        self.assertEqual('Bright Dental', c['appName'])
        self.assertEqual('#064a69', c['theme']['colors']['dark'])
        self.assertEqual(f"http://kit.test/{corporate['photo']}", c['theme']['photoUrl'])
        self.assertEqual('Bright Dental', c['brand']['name'])
        self.assertEqual('#f59e0b', c['brand']['colors']['accent'])
        html = self.get('/').content.decode()
        self.assertIn('<img src="https://example.com/bright.svg"', html)
        self.assertIn('<title>Bright Dental</title>', html)

    def test_my_brand_env_wins_over_kit_config_brand_which_wins_over_corporate(self):
        self.write_kit_config({'theme': 'my-brand', 'useCase': 'telehealth', 'brand': {
            'name': 'Config Co', 'logo': 'https://example.com/config.png', 'colors': {'primary': '#111827', 'accent': '#22c55e', 'dark': '#030712'},
            'texts': {'text1': 'From the config', 'text2': ''},
        }})
        corporate = next(t for t in kit.catalog()['themes'] if t['key'] == 'corporate')
        t = kit.theme()
        self.assertEqual('Config Co', t['name'])
        self.assertEqual(['#111827', '#22c55e', '#030712'], [t['colors']['primary'], t['colors']['accent'], t['colors']['dark']])
        self.assertEqual(corporate['colors']['primary_hover'], t['colors']['primary_hover'])
        self.assertEqual(corporate['texts']['text2'], t['texts']['text2'])

        # Only six-digit hex colours and https logos count from .env; an empty name leaves the config's.
        self.set_env(KIT_BRAND_NAME='', KIT_BRAND_PRIMARY='#abc', KIT_BRAND_ACCENT='#7c3aed', KIT_BRAND_LOGO_URL='http://insecure.example.com/l.png')
        t = kit.theme()
        self.assertEqual('Config Co', t['name'])
        self.assertEqual('#111827', t['colors']['primary'])
        self.assertEqual('#7c3aed', t['colors']['accent'])
        self.assertEqual('https://example.com/config.png', t['logo'])

        # A KIT_BRAND_PRIMARY sets all the colours (the config's dark no longer applies).
        self.set_env(KIT_BRAND_PRIMARY='#7C3AED', KIT_BRAND_ACCENT='not-a-colour')
        self.assertEqual({'primary': '#7c3aed', 'primary_hover': '#7c3aed', 'dark': '#381a6b', 'accent': '#22c55e', 'on_primary': '#ffffff'},
                         kit.theme()['colors'])
        self.set_env(KIT_BRAND_NAME='Env Co')
        self.assertEqual('Env Co', kit.app_name())

    def test_my_brand_without_any_brand_is_the_corporate_look(self):
        self.theme('my-brand')
        corporate = next(t for t in kit.catalog()['themes'] if t['key'] == 'corporate')
        t = kit.theme()
        self.assertEqual('my-brand', t['key'])
        self.assertEqual(corporate['name'], t['name'])
        self.assertEqual(corporate['colors'], t['colors'])
        self.assertIsNone(t['logo'])

    def test_pages_carry_the_theme_css_variables_for_light_and_dark(self):
        tokens = theme.tokens(kit.theme())
        html = self.get('/').content.decode()
        self.assertIn(':root{--primary:' + tokens['light']['--primary'], html)
        self.assertIn(':root[data-scheme="dark"]{--primary:', html)
        self.assertIn('--bg:' + tokens['dark']['--bg'], html)
        self.assertIn('prefers-color-scheme: dark', html)
        self.assertIn("localStorage.getItem('kit-scheme')", html)


class KitFolderEnvTests(KitTestCase):
    def test_the_kit_folder_env_is_read_like_docker_compose_reads_it(self):
        parsed = envfile.parse('\n'.join([
            '# The look', 'KIT_THEME=my-brand', 'KIT_BRAND_NAME=Bright Dental', 'KIT_BRAND_PRIMARY=#0ea5e9', 'KIT_BRAND_ACCENT="#f59e0b"',
            "KIT_BRAND_LOGO_URL='https://example.com/l.svg'", 'KIT_USE_CASE=', 'HOST_ACCESS_CODE=abc # the host code',
            'export KIT_TIMEZONE=Europe/Berlin', 'not a setting', '  ', 'KIT_JOIN_EARLY_MINUTES = 15',
        ]))
        self.assertEqual({
            'KIT_THEME': 'my-brand', 'KIT_BRAND_NAME': 'Bright Dental', 'KIT_BRAND_PRIMARY': '#0ea5e9', 'KIT_BRAND_ACCENT': '#f59e0b',
            'KIT_BRAND_LOGO_URL': 'https://example.com/l.svg', 'KIT_USE_CASE': '', 'HOST_ACCESS_CODE': 'abc', 'KIT_TIMEZONE': 'Europe/Berlin',
            'KIT_JOIN_EARLY_MINUTES': '15',
        }, parsed)

    def test_values_already_set_win(self):
        path = self.kit_config_path.parent / '.env'
        path.write_text('KIT_TEST_ONLY_VALUE=from the kit folder\nPATH=/not/this\n')
        envfile.load(path)
        self.assertEqual('from the kit folder', os.environ['KIT_TEST_ONLY_VALUE'])
        self.assertNotEqual('/not/this', os.environ['PATH'])
