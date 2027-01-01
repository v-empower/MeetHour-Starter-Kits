"""Every page renders with the theme and the use case's texts; static files are served from public/."""
import json
import re

from django.utils.html import escape

from .. import kitconfig as kit
from .base import KitTestCase

USE_CASES = ['telehealth', 'booking', 'classroom', 'webinar', 'support', 'paid-sessions', 'live-shopping', 'white-label', 'quality-review']


def page_data(html: str) -> dict:
    m = re.search(r'<script id="kit-data" type="application/json">(.*?)</script>', html, re.S)
    return json.loads(m.group(1)) if m else {}


class PageTests(KitTestCase):
    def test_every_page_renders_for_each_use_case(self):
        for key in USE_CASES:
            with self.subTest(use_case=key):
                self.use_case(key)
                u = kit.use_case()
                t = kit.theme()
                home = self.get('/')
                self.assertEqual(200, home.status_code)
                for text in (t['texts']['text1'], t['texts']['features_title'], t['texts']['video_title'], 'How it works',
                             kit.fill(u['copy']['cta']), 'Demo mode: sample data and a 10-minute test meeting'):
                    self.assertContains(home, escape(text), html=False)
                for snippet in ('/themes/clinic.jpg', 'class="feather feather-', '/css/kit.css?v=', '/js/kit.js?v='):
                    self.assertContains(home, snippet)
                heading = kit.fill(u['copy']['cta'] if u['flow'] == 'queue' else u['copy']['book']['title'])
                book = self.get('/book')
                self.assertContains(book, '<title>Book · Clinic</title>')
                self.assertContains(book, 'id="book-form"')
                self.assertContains(book, escape(heading))
                self.assertContains(book, '/js/book.js')
                waiting = self.get('/visit/b_abc/waiting?t=x')
                self.assertContains(waiting, 'id="waiting"')
                self.assertContains(waiting, 'id="kit-data"')
                self.assertContains(waiting, '/js/waiting.js')
                visit = self.get('/visit/b_abc?t=x')
                self.assertContains(visit, f"Getting your {u['session']['noun']} ready…")
                self.assertContains(visit, '/js/visit.js')
                host = self.get('/host')
                self.assertContains(host, '<title>Host dashboard · Clinic</title>')
                self.assertContains(host, 'id="host"')
                self.assertContains(host, '/js/host.js')
                session = self.get('/host/session/s_abc')
                self.assertContains(session, 'Starting…')
                self.assertEqual('host', page_data(session.content.decode())['role'])

    def test_the_home_page_follows_kit_theme(self):
        for key in ['education', 'events', 'fitness', 'legal']:
            self.theme(key)
            t = kit.theme()
            home = self.get('/')
            self.assertContains(home, f'/themes/{key}.jpg')
            self.assertContains(home, escape(t['texts']['text1']))
            self.assertContains(home, f"<title>{escape(t['name'])}</title>")
            self.assertContains(home, f'<meta name="description" content="{escape(t["texts"]["text2"] or t["summary"])}">')

    def test_the_header_links_follow_the_use_case(self):
        home = self.get('/')
        self.assertContains(home, 'href="/book">Book a video visit</a>')
        self.assertContains(home, 'href="/host">Clinician</a>')
        self.assertContains(home, 'href="/book">Book a video visit →</a>')
        self.use_case('webinar')
        self.assertContains(self.get('/'), 'href="/host">Organiser</a>')
        self.use_case('live-shopping')  # no booking page: the call to action opens the host dashboard
        self.assertNotContains(self.get('/'), 'href="/book"')

    def test_the_page_data_carries_the_texts_for_the_scripts(self):
        host = page_data(self.get('/host').content.decode())
        self.assertEqual(('demo', 'Clinician', 'Clinician dashboard', False), (host['hint'], host['hostLabel'], host['title'], host['live']))
        self.assertEqual(kit.theme()['colors']['primary'], host['colors']['primary'])
        waiting = page_data(self.get('/visit/b_1/waiting').content.decode())
        self.assertIs(True, waiting['admit'])
        self.assertTrue(waiting['demoNote'].startswith('Demo mode: no Meet Hour account is connected'))  # copy.demo.booked
        self.assertEqual('Scheduled on Meet Hour', page_data(self.get('/host').content.decode())['scheduledLabel'])
        self.assertIn('doneText', waiting['copy'])
        self.assertEqual('b_1', waiting['id'])
        book = page_data(self.get('/book').content.decode())
        self.assertEqual(('one_to_one', 'UTC'), (book['flow'], book['timezone']))
        self.live_mode()
        live = self.get('/host')
        self.assertEqual((None, True), (page_data(live.content.decode())['hint'], page_data(live.content.decode())['live']))
        self.assertNotContains(self.get('/'), 'Demo mode: sample data')
        self.assertIsNone(page_data(self.get('/visit/b_1/waiting').content.decode())['demoNote'])

    def test_the_page_data_carries_the_use_case_features(self):
        # Paid sessions: the payment step in the waiting room.
        self.use_case('paid-sessions')
        waiting = page_data(self.get('/visit/b_1/waiting').content.decode())
        self.assertEqual({'provider': 'test', 'mode': 'booking', 'price': 2500, 'currency': 'USD', 'label': 'Seat'}, waiting['payments'])
        self.assertEqual('Test payment: no money is taken.', waiting['payCopy']['test'])
        self.assertNotContains(self.get('/'), 'data-shop')
        # Live shopping: the shop on the home and visit pages, the Orders tab and the Webinar plan badge.
        self.use_case('live-shopping')
        home = self.get('/')
        self.assertContains(home, 'data-shop')
        self.assertContains(home, '/js/home.js')
        shop = page_data(home.content.decode())['shop']
        self.assertEqual(('test', 'Shop'), (shop['provider'], shop['copy']['title']))
        self.assertIn('feather-shopping-bag', shop['iconSvg'])
        self.assertEqual(shop, page_data(self.get('/visit/b_1').content.decode())['shop'])
        host = page_data(self.get('/host').content.decode())
        self.assertEqual((True, False, 'Needs the Meet Hour Webinar plan in live mode'), (host['sells'], host['observer'], host['planBadge']))
        self.use_case('fundraising')
        self.assertIn('feather-heart', page_data(self.get('/').content.decode())['shop']['iconSvg'])
        # Quality review: Observe silently.
        self.use_case('quality-review')
        host = page_data(self.get('/host').content.decode())
        self.assertEqual((False, True, None), (host['sells'], host['observer'], host['planBadge']))
        self.assertEqual('Observe silently', host['observerCopy']['button'])
        self.assertEqual('Observing', page_data(self.get('/host/session/s_1?observe=1').content.decode())['observerCopy']['title'])
        self.assertIsNone(page_data(self.get('/visit/b_1').content.decode())['shop'])

    def test_page_data_is_safe_inside_the_script_element(self):
        self.write_kit_config({'theme': 'my-brand', 'useCase': 'telehealth', 'brand': {'name': '</script><b>x'}})
        html = self.get('/host').content.decode()
        self.assertNotIn('</script><b>', html)
        self.assertIn('&lt;/script&gt;&lt;b&gt;x', html)  # the brand name in the header

    def test_footer_credits_meet_hour_except_on_white_label_kits(self):
        self.assertContains(self.get('/'), 'Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a>')
        self.use_case('white-label')
        home = self.get('/')
        self.assertNotContains(home, 'Video meetings by')
        self.assertContains(home, 'Photo: Unsplash')

    def test_unknown_pages_are_themed_404s(self):
        r = self.get('/nowhere')
        self.assertEqual(404, r.status_code)
        self.assertContains(r, 'This page could not be found', status_code=404)
        self.assertContains(r, 'class="brand"', status_code=404)
        self.assertEqual(404, self.get('/visit/a/b/c').status_code)

    def test_static_files_and_theme_photos_are_served_from_public(self):
        for url, kind in (('/themes/clinic.jpg', 'image/jpeg'), ('/css/kit.css', 'text/css'), ('/js/kit.js', 'javascript')):
            r = self.get(url)
            self.assertEqual(200, r.status_code, url)
            self.assertIn(kind, r['Content-Type'])
