"""Payments (contract › Use case features › Payments): paid bookings, products and orders, test payments, Stripe
Checkout (the Stripe HTTP calls faked) and the Stripe webhook signature."""
import hashlib
import json
import time

from .. import payments as pay
from .. import service
from ..models import Booking, Order
from .base import KitTestCase


class PaidBookingTests(KitTestCase):
    def setUp(self):
        super().setUp()
        self.use_case('paid-sessions')  # group flow, $25.00 a seat

    def book(self) -> dict:
        s = service.sessions()['sessions'][0]
        return service.create_booking({'name': 'Jordan Reyes', 'email': 'jordan@example.com', 'sessionId': s['id']})

    def test_config_says_how_payments_work(self):
        self.assertEqual({'provider': 'test', 'mode': 'booking', 'price': 2500, 'currency': 'USD', 'label': 'Seat'},
                         self.get('/api/kit/config').json()['payments'])
        self.set_env(KIT_PRICE='1999', KIT_CURRENCY='eur', STRIPE_SECRET_KEY='sk_test_x')
        self.assertEqual({'provider': 'stripe', 'mode': 'booking', 'price': 1999, 'currency': 'EUR', 'label': 'Seat'},
                         self.get('/api/kit/config').json()['payments'])
        self.set_env(KIT_PRICE='free', KIT_CURRENCY='euro')
        self.assertEqual((2500, 'USD'), pay.booking_price())
        self.set_env(KIT_PRICE='19.99')
        self.assertEqual((20, 'USD'), pay.booking_price())

    def test_a_new_booking_is_unpaid_and_cannot_join_until_paid(self):
        self.fake_demo()
        r = self.book()
        b = r['booking']
        self.assertEqual(('unpaid', 2500, 'USD'), (b['paymentStatus'], b['amount'], b['currency']))
        self.assertNotIn('paidAt', b)
        res = self.post(f"/api/kit/bookings/{b['id']}/join", {}, {'X-Booking-Token': r['guestToken']})
        self.assertEqual(402, res.status_code)
        self.assertEqual({'error': 'payment_required', 'message': 'Please pay to join.'}, res.json())
        self.assertEqual(404, self.post(f"/api/kit/bookings/{b['id']}/pay", {}, {'X-Booking-Token': 'wrong'}).status_code)
        paid = self.post(f"/api/kit/bookings/{b['id']}/pay", {}, {'X-Booking-Token': r['guestToken']}).json()
        self.assertEqual('paid', paid['booking']['paymentStatus'])
        self.assertTrue(paid['booking']['paidAt'])
        self.assertNotIn('checkoutUrl', paid)
        again = self.post(f"/api/kit/bookings/{b['id']}/pay", {}, {'X-Booking-Token': r['guestToken']}).json()
        self.assertEqual('paid', again['booking']['paymentStatus'])
        self.assertTrue(service.join(b['id'], r['guestToken'])['join']['demo'])

    def test_an_unpaid_booking_holds_its_seat(self):
        s = service.sessions()['sessions'][0]
        before = s['seatsLeft']
        self.book()
        self.assertEqual(before - 1, service.sessions()['sessions'][0]['seatsLeft'])

    def test_sample_bookings_have_paid_already(self):
        upcoming = service.overview()['upcoming'][0]
        self.assertTrue(all(b['paymentStatus'] == 'paid' and b['paidAt'] for b in upcoming['bookings']))

    def test_stripe_checkout_for_a_booking(self):
        self.set_env(STRIPE_SECRET_KEY='sk_test_123')
        self.http.route('api.stripe.com/v1/checkout/sessions', (200, {'id': 'cs_test_1', 'url': 'https://checkout.stripe.com/c/pay/cs_test_1'}))
        r = self.book()
        bid = r['booking']['id']
        res = self.post(f'/api/kit/bookings/{bid}/pay', {'returnUrl': 'https://evil.example/x'}, {'X-Booking-Token': r['guestToken']}).json()
        self.assertEqual('https://checkout.stripe.com/c/pay/cs_test_1', res['checkoutUrl'])
        self.assertEqual('unpaid', res['booking']['paymentStatus'])
        self.assertNotIn('cs_test_1', json.dumps(res['booking']))
        sent = [s for s in self.http.sent if 'checkout/sessions' in s.url][-1]
        self.assertEqual('POST', sent.method)
        self.assertEqual('Bearer sk_test_123', sent.headers['Authorization'])
        self.assertIn('application/x-www-form-urlencoded', sent.headers['Content-Type'])
        form = sent.form()
        self.assertEqual('payment', form['mode'])
        self.assertEqual('usd', form['line_items[0][price_data][currency]'])
        self.assertEqual('2500', form['line_items[0][price_data][unit_amount]'])
        self.assertTrue(form['line_items[0][price_data][product_data][name]'].startswith('Seat: '))
        self.assertEqual('1', form['line_items[0][quantity]'])
        self.assertEqual('jordan@example.com', form['customer_email'])
        self.assertEqual(bid, form['client_reference_id'])
        self.assertEqual(bid, form['metadata[booking_id]'])
        # returnUrl elsewhere than KIT_PUBLIC_URL: back to the guest's own waiting room.
        self.assertEqual(f"http://kit.test/visit/{bid}/waiting?t={r['guestToken']}&paid=1", form['success_url'])
        self.assertEqual(f"http://kit.test/visit/{bid}/waiting?t={r['guestToken']}", form['cancel_url'])
        self.assertEqual('cs_test_1', Booking.objects.get(id=bid).checkout_session_id)

        self.post(f'/api/kit/bookings/{bid}/pay', {'returnUrl': 'http://kit.test/visit/x?paid=1'}, {'X-Booking-Token': r['guestToken']})
        self.assertEqual('http://kit.test/visit/x?paid=1', [s for s in self.http.sent if 'checkout/sessions' in s.url][-1].form()['success_url'])

        # Without webhooks: reading the booking asks Stripe.
        self.http.route('checkout/sessions/cs_test_1', (200, {'id': 'cs_test_1', 'payment_status': 'unpaid'}))
        Booking.objects.filter(id=bid).update(checkout_session_id='cs_test_1')
        got = self.get(f'/api/kit/bookings/{bid}', {'X-Booking-Token': r['guestToken']}).json()
        self.assertEqual('unpaid', got['booking']['paymentStatus'])
        self.http.route('checkout/sessions/cs_test_1', (200, {'id': 'cs_test_1', 'payment_status': 'paid'}))
        got = self.get(f'/api/kit/bookings/{bid}', {'X-Booking-Token': r['guestToken']}).json()
        self.assertEqual('paid', got['booking']['paymentStatus'])
        self.assertEqual('GET', self.http.sent[-1].method)

    def test_stripe_errors_answer_502_payment_failed(self):
        self.set_env(STRIPE_SECRET_KEY='sk_test_bad')
        self.http.route('api.stripe.com', (401, {'error': {'message': 'Invalid API Key provided.'}}))
        r = self.book()
        res = self.post(f"/api/kit/bookings/{r['booking']['id']}/pay", {}, {'X-Booking-Token': r['guestToken']})
        self.assertEqual(502, res.status_code)
        self.assertEqual({'error': 'payment_provider', 'message': 'Invalid API Key provided.'}, res.json())

    def test_bookings_of_use_cases_without_payments_need_none(self):
        self.use_case('classroom')
        r = self.book()
        self.assertEqual('none', r['booking']['paymentStatus'])
        self.assertNotIn('amount', r['booking'])
        res = self.post(f"/api/kit/bookings/{r['booking']['id']}/pay", {}, {'X-Booking-Token': r['guestToken']})
        self.assertEqual(409, res.status_code)
        self.assertEqual('no_payment', res.json()['error'])


class OrderTests(KitTestCase):
    def setUp(self):
        super().setUp()
        self.use_case('live-shopping')

    def order(self, **extra):
        return self.post('/api/kit/orders', {'productId': 'p_1', 'quantity': 2, 'name': 'Jordan Reyes', 'email': 'jordan@example.com', **extra})

    def test_products_have_the_api_shape(self):
        products = self.get('/api/kit/products').json()['products']
        self.assertGreater(len(products), 0)
        self.assertEqual({'id', 'name', 'description', 'price', 'currency', 'imageUrl'}, set(products[0]))
        self.assertEqual(('p_1', 'Linen apron', 3200, 'USD', ''), tuple(products[0][k] for k in ('id', 'name', 'price', 'currency', 'imageUrl')))
        c = self.get('/api/kit/config').json()['payments']
        self.assertEqual(('test', 'products'), (c['provider'], c['mode']))

    def test_kit_config_products_replace_the_list_and_images_become_absolute(self):
        self.write_kit_config({'theme': 'clinic', 'useCase': 'live-shopping', 'products': [
            {'id': 'own', 'name': 'Own thing', 'price': 500, 'currency': 'eur', 'image': 'themes/clinic.jpg'},
            {'id': 'bad', 'name': 'No price'},
        ]})
        products = self.get('/api/kit/products').json()['products']
        self.assertEqual(1, len(products))
        self.assertEqual(('own', 'EUR', 'http://kit.test/themes/clinic.jpg'), (products[0]['id'], products[0]['currency'], products[0]['imageUrl']))
        self.write_kit_config({'theme': 'clinic', 'useCase': 'live-shopping', 'products': []})  # an empty list keeps the use case's
        self.assertEqual('p_1', self.get('/api/kit/products').json()['products'][0]['id'])

    def test_use_cases_without_products_list_none(self):
        self.use_case('telehealth')
        self.assertEqual({'products': []}, self.get('/api/kit/products').json())
        self.assertEqual(404, self.order().status_code)

    def test_test_payments_mark_an_order_paid_at_once(self):
        r = self.order()
        self.assertEqual(201, r.status_code)
        body = r.json()
        self.assertEqual(['order', 'orderToken'], list(body))
        o = body['order']
        self.assertEqual(['id', 'productId', 'productName', 'quantity', 'amount', 'currency', 'buyerName', 'buyerEmail', 'status', 'createdAt', 'paidAt'], list(o))
        self.assertEqual(('p_1', 'Linen apron', 2, 6400, 'USD', 'paid'), tuple(o[k] for k in ('productId', 'productName', 'quantity', 'amount', 'currency', 'status')))
        self.assertTrue(o['paidAt'])
        self.assertEqual(hashlib.sha256(body['orderToken'].encode()).hexdigest(), Order.objects.get(id=o['id']).token_hash)
        self.assertEqual(o['id'], self.get(f"/api/kit/orders/{o['id']}", {'X-Order-Token': body['orderToken']}).json()['order']['id'])
        self.assertEqual(404, self.get(f"/api/kit/orders/{o['id']}", {'X-Order-Token': 'wrong'}).status_code)
        self.assertEqual(404, self.get(f"/api/kit/orders/{o['id']}").status_code)
        orders = self.get('/api/kit/host/overview', self.host_headers()).json()['orders']
        self.assertEqual(o['id'], orders[0]['id'])

    def test_orders_are_validated(self):
        missing = self.order(productId='nope')
        self.assertEqual(404, missing.status_code)
        self.assertEqual('not_found', missing.json()['error'])
        for quantity, kept in ((0, 1), (11, 10), (2.7, 2), ('two', 1), (None, 1), ('3', 3)):
            self.assertEqual(kept, self.order(quantity=quantity).json()['order']['quantity'], quantity)
        self.assertEqual(422, self.order(name='').status_code)
        self.assertEqual(422, self.order(email='').status_code)

    def test_stripe_checkout_for_an_order_and_the_webhook_marks_it_paid(self):
        self.set_env(STRIPE_SECRET_KEY='sk_test_123', STRIPE_WEBHOOK_SECRET='whsec_test')
        self.http.route('api.stripe.com/v1/checkout/sessions', (200, {'id': 'cs_test_9', 'url': 'https://checkout.stripe.com/c/pay/cs_test_9'}))
        body = self.order(returnUrl='http://kit.test/visit/b_1?shop=1').json()
        self.assertEqual('http://kit.test/', self.http.sent[-1].form()['cancel_url'].replace('visit/b_1?shop=1', ''))
        self.assertEqual('https://checkout.stripe.com/c/pay/cs_test_9', body['checkoutUrl'])
        self.assertEqual('unpaid', body['order']['status'])
        form = self.http.sent[-1].form()
        self.assertEqual(('3200', '2', body['order']['id'], 'http://kit.test/visit/b_1?shop=1'),
                         (form['line_items[0][price_data][unit_amount]'], form['line_items[0][quantity]'], form['metadata[order_id]'], form['success_url']))

        event = json.dumps({'type': 'checkout.session.completed', 'data': {'object': {
            'id': 'cs_test_9', 'payment_status': 'paid', 'metadata': {'order_id': body['order']['id']}}}}).encode()
        r = self.post('/api/webhooks/stripe', raw=event, headers={'Stripe-Signature': pay.sign(event, 'whsec_test', int(time.time()))})
        self.assertEqual(200, r.status_code)
        self.assertEqual({'received': True}, r.json())
        self.assertEqual('paid', Order.objects.get(id=body['order']['id']).status)


class StripeWebhookTests(KitTestCase):
    def setUp(self):
        super().setUp()
        self.use_case('paid-sessions')
        self.set_env(STRIPE_SECRET_KEY='sk_test_123', STRIPE_WEBHOOK_SECRET='whsec_test')
        s = service.sessions()['sessions'][0]
        self.booking = service.create_booking({'name': 'Jordan', 'email': 'jordan@example.com', 'sessionId': s['id']})['booking']
        self.event = json.dumps({'id': 'evt_1', 'type': 'checkout.session.completed', 'data': {'object': {
            'id': 'cs_1', 'payment_status': 'paid', 'metadata': {'booking_id': self.booking['id']}}}}).encode()

    def deliver(self, body: bytes, header: str | None):
        return self.post('/api/webhooks/stripe', raw=body, headers={'Stripe-Signature': header} if header is not None else {})

    def status(self) -> str:
        return Booking.objects.get(id=self.booking['id']).payment_status

    def test_bad_missing_or_old_signatures_change_nothing(self):
        now = int(time.time())
        for header in (None, '', 't=1,v1=bad', pay.sign(self.event, 'other-secret', now), pay.sign(self.event, 'whsec_test', now - 301),
                       f'v1={pay.sign(self.event, "whsec_test", now).split("v1=")[1]}'):
            r = self.deliver(self.event, header)
            self.assertEqual(400, r.status_code, header)
            self.assertEqual('bad_signature', r.json()['error'])
        self.assertEqual(400, self.deliver(self.event + b' ', pay.sign(self.event, 'whsec_test', now)).status_code)  # raw body
        self.assertEqual('unpaid', self.status())

    def test_a_signed_completed_checkout_marks_the_booking_paid(self):
        now = int(time.time())
        unpaid = json.dumps({'type': 'checkout.session.completed', 'data': {'object': {'payment_status': 'unpaid',
                            'metadata': {'booking_id': self.booking['id']}}}}).encode()
        self.assertEqual(200, self.deliver(unpaid, pay.sign(unpaid, 'whsec_test', now)).status_code)
        self.assertEqual('unpaid', self.status())
        # Several v1 signatures (Stripe rolls secrets): one matching is enough.
        header = pay.sign(self.event, 'whsec_test', now) + ',v1=' + '0' * 64
        self.assertEqual({'received': True}, self.deliver(self.event, header).json())
        self.assertEqual('paid', self.status())

    def test_without_a_webhook_secret_nothing_is_accepted(self):
        self.set_env(STRIPE_WEBHOOK_SECRET='')
        self.assertEqual(400, self.deliver(self.event, pay.sign(self.event, '', int(time.time()))).status_code)
