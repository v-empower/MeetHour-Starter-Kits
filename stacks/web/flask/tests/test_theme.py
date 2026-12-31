"""Themes: the 22 dashboard themes and My brand, their light and dark tokens, and the kit folder's .env reader."""
import json

from conftest import FIXTURES
from starterkit import envfile, kitconfig, theme


def test_reads_all_22_dashboard_themes_and_defaults_to_clinic():
    assert len(kitconfig.catalog()['themes']) == 22
    assert kitconfig.theme()['key'] == 'clinic'
    assert kitconfig.use_case()['key'] == 'telehealth'


def test_computes_the_same_tokens_as_the_other_kit_stacks():
    # fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
    expected = json.loads((FIXTURES / 'theme-tokens.json').read_text())
    for t in kitconfig.catalog()['themes']:
        assert theme.tokens(t) == expected[t['key']], t['key']


def test_keeps_buttons_and_text_readable_in_every_theme_light_and_dark():
    for t in kitconfig.catalog()['themes']:
        tokens = theme.tokens(t)
        light, dark = tokens['light'], tokens['dark']
        assert theme.contrast(light['--primary'], light['--on-primary']) >= 4.5, t['key']
        assert theme.contrast(light['--text'], light['--bg']) >= 7, t['key']
        assert theme.contrast(dark['--text'], dark['--bg']) >= 7, t['key']
        assert theme.contrast(light['--band-text'], light['--band-bg']) >= 4.5, t['key']


def test_colour_maths():
    assert theme.hex_to_rgb('#f80') == [255, 136, 0]
    assert theme.hex_to_rgb('nothing') == [0, 0, 0]
    assert theme.mix('#000000', '#ffffff', 0.5) == '#808080'
    assert abs(theme.contrast('#000000', '#ffffff') - 21) < 0.001
    assert theme.safe('red;}</style>') == '#000000'


def test_kit_theme_and_use_case_override_kit_config_and_unknown_keys_fall_back(kit):
    kit.theme('legal')
    kit.use_case('webinar')
    assert kitconfig.theme()['key'] == 'legal'
    assert kitconfig.use_case()['key'] == 'webinar'
    kit.theme('no-such-theme')
    kit.use_case('no-such-use-case')
    assert kitconfig.theme()['key'] == 'clinic'
    assert kitconfig.use_case()['key'] == 'telehealth'


def test_the_use_case_defaults_to_the_themes_own(kit):
    kit.config({'theme': 'education'})
    assert kitconfig.use_case()['key'] == 'classroom'


def test_my_brand_from_the_env_over_kit_config(kit):
    kit.config({'theme': 'my-brand', 'brand': {'name': 'From config', 'colors': {'primary': '#111111'}, 'texts': {'text1': 'Our own words', 'text2': ''}}})
    kit.env(KIT_BRAND_NAME='Bright Dental', KIT_BRAND_PRIMARY='#0EA5E9', KIT_BRAND_ACCENT='#f59e0b', KIT_BRAND_LOGO_URL='http://insecure.example/logo.png')
    t = kitconfig.theme()
    assert t['key'] == 'my-brand'
    assert t['name'] == 'Bright Dental' and kitconfig.app_name() == 'Bright Dental'
    assert t['colors'] == {'primary': '#0ea5e9', 'primary_hover': '#0ea5e9', 'dark': kitconfig.mix_dark('#0ea5e9'), 'accent': '#f59e0b', 'on_primary': '#ffffff'}
    assert t['logo'] is None  # only https logos
    assert t['texts']['text1'] == 'Our own words'
    assert t['texts']['text2'] == kitconfig._find_theme('corporate')['texts']['text2']  # empty brand texts keep the theme's
    kit.env(KIT_BRAND_LOGO_URL='https://cdn.example/logo.png')
    assert kitconfig.theme()['logo'] == 'https://cdn.example/logo.png'


def test_fills_texts_with_the_use_case_words(kit):
    kit.use_case('classroom')
    assert kitconfig.fill('{host} starts the {noun}') == f"{kitconfig.use_case()['hostLabel'].lower().capitalize()} starts the {kitconfig.use_case()['session']['noun']}"
    assert kitconfig.fill('{unknown} stays') == '{unknown} stays'


def test_reads_the_kit_folder_env_like_docker_compose():
    parsed = envfile.parse('# comment\nKIT_BRAND_PRIMARY=#0ea5e9\nKIT_BRAND_NAME=Bright Dental  # note\nexport A="two words"\nC="line\\nnext"\nB=\'single # kept\'\nnot a line\n')
    assert parsed == {'KIT_BRAND_PRIMARY': '#0ea5e9', 'KIT_BRAND_NAME': 'Bright Dental', 'A': 'two words', 'C': 'line\nnext', 'B': 'single # kept'}
