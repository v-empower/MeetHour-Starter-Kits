"""Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page and GET /api/kit/config."""
from markupsafe import escape

from starterkit import kitconfig


def test_every_theme_with_every_use_case_renders_the_home_page_and_the_config(client, kit):
    catalog = kitconfig.catalog()
    themes = [t['key'] for t in catalog['themes']] + ['my-brand']
    use_cases = list(catalog['useCases'])
    assert len(themes) == 23 and len(use_cases) == 18
    kit.env(KIT_BRAND_NAME='Bright Dental', KIT_BRAND_PRIMARY='#0ea5e9')
    checked = 0
    for theme_key in themes:
        for use_case_key in use_cases:
            kit.theme(theme_key)
            kit.use_case(use_case_key)
            t, u = kitconfig.theme(), kitconfig.use_case()
            what = f'{theme_key} × {use_case_key}'

            home = client.get('/')
            assert home.status_code == 200, what
            html = home.get_data(as_text=True)
            assert str(escape(t['texts']['text1'])) in html, what
            assert str(escape(kitconfig.fill(u['copy']['cta']))) in html, what
            assert f'<title>{escape(kitconfig.app_name())}</title>' in html, what
            assert ('data-shop' in html) == bool(kitconfig.products()), what
            assert ('Video meetings by' in html) == (not u.get('whiteLabel')), what

            config = client.get('/api/kit/config')
            assert config.status_code == 200, what
            c = config.get_json()
            assert c['theme']['key'] == theme_key and c['useCase']['key'] == use_case_key, what
            assert c['theme']['texts']['text1'], what
            assert (c['payments'] or {}).get('mode') == (u.get('payment') or {}).get('mode'), what
            checked += 1
    assert checked == 23 * 18
