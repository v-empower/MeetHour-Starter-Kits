"""The pages: what each one renders for the page scripts (#kit-data), per flow and use case feature, light and dark."""
import json
import re

from markupsafe import escape

from starterkit import kitconfig


def page_data(html: str) -> dict:
    return json.loads(re.search(r'<script type="application/json" id="kit-data">(.*?)</script>', html, re.S).group(1))


def test_the_home_page_shows_the_theme_and_the_use_case(client, kit):
    kit.theme('dental')
    html = client.get('/').get_data(as_text=True)
    t = kitconfig.theme()
    assert str(escape(t['texts']['text1'])) in html and f"url(/{t['photo']})" in html
    assert 'Demo mode: sample data and a 10-minute test meeting' in html and 'href="/book"' in html
    assert '@media (prefers-color-scheme: dark)' in html and ':root[data-scheme="dark"]' in html
    assert re.search(r'/css/kit\.css\?v=\d+', html) and re.search(r'/js/kit\.js\?v=\d+', html)
    assert 'data-shop' not in html and 'kit-data' not in html


def test_queue_use_cases_book_from_the_home_page_too(client, kit):
    kit.use_case('support')  # queue: /book is the queue
    assert 'href="/book"' in client.get('/').get_data(as_text=True)


def test_the_booking_page_per_flow(client, kit):
    html = client.get('/book').get_data(as_text=True)
    assert 'data-days' in html and 'data-slots' in html and 'Times in UTC.' in html and '/js/book.js' in html
    assert page_data(html) == {'flow': 'one_to_one', 'copy': kitconfig.use_case()['copy']['book'], 'vars': kitconfig.text_vars(), 'timezone': 'UTC'}
    kit.use_case('classroom')
    html = client.get('/book').get_data(as_text=True)
    assert 'data-sessions' in html and 'data-days' not in html and 'class="layout-2"' in html
    kit.use_case('support')
    html = client.get('/book').get_data(as_text=True)
    assert 'data-sessions' not in html and 'data-days' not in html and 'max-width: 560px' in html
    assert 'id="email" name="email" type="email" autocomplete="email">' in html  # not required for the queue


def test_live_shopping_has_a_registration_page(client, kit):
    kit.use_case('live-shopping')
    html = client.get('/').get_data(as_text=True)
    assert '<a href="/book">Register</a>' in html and 'data-shop' in html and '/js/shop.js' in html
    assert client.get('/book').status_code == 200


def test_the_waiting_room_has_the_demo_note_and_the_payment_step_for_paid_bookings(client, kit):
    data = page_data(client.get('/visit/b_1/waiting').get_data(as_text=True))
    assert data['id'] == 'b_1' and data['admit'] is True and data['demoNote'].startswith('Demo mode')
    assert data['pay'] is None and data['payments'] is None and data['copy']['done']
    kit.use_case('paid-sessions')
    data = page_data(client.get('/visit/b_1/waiting').get_data(as_text=True))
    assert data['pay']['button'] == 'Pay {amount}' and data['payments']['mode'] == 'booking' and 'feather-credit-card' in data['icons']['pay']


def test_the_meeting_page_and_its_shop(client, kit):
    html = client.get('/visit/b_1').get_data(as_text=True)
    assert page_data(html)['role'] == 'guest' and '/js/visit.js' in html and 'data-shop' not in html
    kit.use_case('fundraising')
    html = client.get('/visit/b_1').get_data(as_text=True)
    assert 'shop-panel card' in html and 'id="kit-shop"' in html


def test_the_host_dashboard_data(client, kit):
    data = page_data(client.get('/host').get_data(as_text=True))
    assert data['hint'] == 'demo' and data['live'] is False and data['planBadge'] is None and data['observer'] is None
    assert data['scheduledLabel'] == 'Scheduled on Meet Hour' and data['shop'] is None and data['payProvider'] is None
    kit.use_case('live-shopping')
    data = page_data(client.get('/host').get_data(as_text=True))
    assert data['planBadge'] == 'Needs the Meet Hour Webinar plan in live mode' and data['shop']['title'] and data['payProvider'] == 'test'
    kit.use_case('quality-review')
    assert page_data(client.get('/host').get_data(as_text=True))['observer']['button'] == 'Observe silently'
    kit.live()
    data = page_data(client.get('/host').get_data(as_text=True))
    assert data['hint'] is None and data['live'] is True


def test_the_host_session_page(client):
    data = page_data(client.get('/host/session/s_1').get_data(as_text=True))
    assert data == {'id': 's_1', 'role': 'host', 'hostLabel': kitconfig.use_case()['hostLabel'], 'vars': kitconfig.text_vars(), 'copy': {}}


def test_unknown_pages_get_the_themed_404_and_unknown_api_routes_json(client):
    r = client.get('/nope')
    assert r.status_code == 404 and 'This page could not be found' in r.get_data(as_text=True)
    for method in ('get', 'post'):
        r = getattr(client, method)('/api/kit/nope')
        assert r.status_code == 404 and r.get_json() == {'error': 'not_found', 'message': 'No such kit API route.'}
    assert client.get('/api/kit/bookings').status_code == 404  # POST only
    assert client.get('/api/kit/health').headers['Cache-Control'] == 'no-store'


def test_public_files_and_theme_photos_are_served(client):
    for path, kind in (('/css/kit.css', 'text/css'), ('/js/kit.js', 'javascript'), ('/themes/clinic.jpg', 'image/jpeg'), ('/favicon.ico', 'icon')):
        r = client.get(path)
        assert r.status_code == 200 and kind in r.headers['Content-Type'], path


def test_my_brand_shows_its_name_and_logo_and_page_data_is_safe(client, kit):
    kit.theme('my-brand')
    kit.env(KIT_BRAND_NAME='Acme </script><b>', KIT_BRAND_LOGO_URL='https://cdn.example/logo.png')
    html = client.get('/host').get_data(as_text=True)
    assert '<img src="https://cdn.example/logo.png" alt="">' in html
    assert '<b>' not in html and 'Acme &lt;/script&gt;&lt;b&gt;' in html


def test_health_and_config(client, kit):
    assert client.get('/api/kit/health').get_json() == {'ok': True, 'mode': 'demo', 'theme': 'clinic', 'useCase': 'telehealth', 'version': kitconfig.catalog()['version']}
    c = client.get('/api/kit/config').get_json()
    assert c['theme']['photoUrl'] == 'http://localhost/themes/clinic.jpg' and c['brand'] is None and c['hostCodeHint'] == 'demo'
    assert c['conference'] == {'domain': 'meethour.io'} and c['appName'] == 'Clinic' and c['timezone'] == 'UTC'
    kit.env(KIT_PUBLIC_URL='https://kit.example.com/')
    assert client.get('/api/kit/config').get_json()['theme']['photoUrl'] == 'https://kit.example.com/themes/clinic.jpg'
    kit.theme('my-brand')
    kit.env(KIT_BRAND_NAME='Acme', KIT_BRAND_PRIMARY='#1f6feb')
    c = client.get('/api/kit/config').get_json()
    assert c['appName'] == 'Acme' and c['brand']['name'] == 'Acme' and c['brand']['colors']['primary'] == '#1f6feb'
