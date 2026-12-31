"""Payments (contract › Use case features › Payments): paid bookings, products and orders, test payments and Stripe Checkout."""
from conftest import book, form_of, host_login, token
from starterkit import kitconfig, payments, store


def test_paid_bookings_are_unpaid_until_paid_and_cannot_join_before(client, kit):
    kit.use_case('paid-sessions')
    config = client.get('/api/kit/config').get_json()['payments']
    assert config == {'provider': 'test', 'mode': 'booking', 'price': 2500, 'currency': 'USD', 'label': 'Seat'}
    r = book(client)
    b = r['booking']
    assert b['paymentStatus'] == 'unpaid' and b['amount'] == 2500 and b['currency'] == 'USD'
    bid = b['id']
    unpaid = client.post(f'/api/kit/bookings/{bid}/join', headers=token(r))
    assert unpaid.status_code == 402 and unpaid.get_json()['error'] == 'payment_required'
    assert client.post(f'/api/kit/bookings/{bid}/pay', json={}, headers={'X-Booking-Token': 'wrong'}).status_code == 404
    paid = client.post(f'/api/kit/bookings/{bid}/pay', json={}, headers=token(r)).get_json()
    assert paid['booking']['paymentStatus'] == 'paid' and 'checkoutUrl' not in paid
    again = client.post(f'/api/kit/bookings/{bid}/pay', json={}, headers=token(r)).get_json()
    assert again['booking']['paymentStatus'] == 'paid' and 'checkoutUrl' not in again
    assert client.post(f'/api/kit/bookings/{bid}/join', headers=token(r)).status_code == 200


def test_the_price_comes_from_kit_price_and_kit_currency(client, kit):
    kit.use_case('marketplace')
    kit.env(KIT_PRICE='4900', KIT_CURRENCY='eur')
    p = client.get('/api/kit/config').get_json()['payments']
    assert p['price'] == 4900 and p['currency'] == 'EUR'
    b = book(client)['booking']
    assert b['amount'] == 4900 and b['currency'] == 'EUR'
    kit.env(KIT_PRICE='lots', KIT_CURRENCY='euros')
    p = client.get('/api/kit/config').get_json()['payments']
    assert p['price'] == kitconfig.use_case()['payment']['price']
    assert p['currency'] == 'USD'


def test_bookings_without_payments_cannot_be_paid(client):
    r = book(client)
    res = client.post(f"/api/kit/bookings/{r['booking']['id']}/pay", json={}, headers=token(r))
    assert res.status_code == 409 and res.get_json()['error'] == 'no_payment'
    assert client.get('/api/kit/config').get_json()['payments'] is None


def test_stripe_checkout_for_a_paid_booking(client, kit, http):
    kit.use_case('paid-sessions')
    kit.stripe()
    assert client.get('/api/kit/config').get_json()['payments']['provider'] == 'stripe'
    r = book(client)
    bid = r['booking']['id']
    res = client.post(f'/api/kit/bookings/{bid}/pay', json={'returnUrl': 'https://evil.example/steal'}, headers=token(r)).get_json()
    assert res['checkoutUrl'] == 'https://checkout.stripe.com/c/pay/cs_test_1' and res['booking']['paymentStatus'] == 'unpaid'
    call = http.sent('api.stripe.com/v1/checkout/sessions')
    assert call['headers']['Authorization'] == 'Bearer sk_test_kit'
    form = form_of(call)
    assert form['mode'] == 'payment'
    assert form['line_items[0][price_data][currency]'] == 'usd'
    assert form['line_items[0][price_data][unit_amount]'] == '2500'
    assert form['line_items[0][price_data][product_data][name]'].startswith('Seat: ')
    assert form['line_items[0][quantity]'] == '1'
    assert form['customer_email'] == 'jordan@example.com'
    assert form['client_reference_id'] == bid and form['metadata[booking_id]'] == bid
    # A returnUrl elsewhere is not followed: the kit's own waiting room (no token in it: Stripe never sees it).
    assert form['success_url'] == form['cancel_url'] == f'http://localhost/visit/{bid}/waiting'
    assert 'cs_test_1' not in str(res['booking'])  # the Checkout Session id stays on the server
    assert store.one('SELECT checkout_id FROM bookings WHERE id = ?', bid)['checkout_id'] == 'cs_test_1'
    # Still unpaid: joining waits; once Stripe says paid, reading the booking marks it paid (no webhook needed).
    assert client.post(f'/api/kit/bookings/{bid}/join', headers=token(r)).status_code == 402
    kit.paid = True
    got = client.get(f'/api/kit/bookings/{bid}', headers=token(r)).get_json()['booking']
    assert got['paymentStatus'] == 'paid'


def test_stripe_goes_back_to_the_return_url_when_it_is_on_the_kit(client, kit, http):
    kit.use_case('paid-sessions')
    kit.stripe()
    kit.env(KIT_PUBLIC_URL='https://kit.example.com/')
    r = book(client)
    back = f"https://kit.example.com/visit/{r['booking']['id']}?checkout=1"
    client.post(f"/api/kit/bookings/{r['booking']['id']}/pay", json={'returnUrl': back}, headers=token(r))
    assert form_of(http.sent('checkout/sessions'))['success_url'] == back


def test_stripe_is_given_no_empty_email(kit, http):
    kit.stripe()
    payments.create_checkout(reference='b_1', metadata_key='booking_id', name='Seat', unit_amount=100, currency='USD', quantity=1,
                             email='', return_url='http://localhost/')
    form = form_of(http.sent('checkout/sessions'))
    assert 'customer_email' not in form and form['metadata[booking_id]'] == 'b_1'


def test_stripe_errors_answer_a_payment_error(client, kit, http):
    kit.use_case('paid-sessions')
    kit.stripe()
    http.on('POST', 'checkout/sessions', (400, {'error': {'message': 'Invalid currency'}}))
    r = book(client)
    res = client.post(f"/api/kit/bookings/{r['booking']['id']}/pay", json={}, headers=token(r))
    assert res.status_code == 502 and res.get_json() == {'error': 'payment_failed', 'message': 'Invalid currency'}


# ---- Products and orders -------------------------------------------------------------------------------------------

def test_products_of_use_cases_that_sell(client, kit):
    assert client.get('/api/kit/products').get_json() == {'products': []}
    kit.use_case('live-shopping')
    products = client.get('/api/kit/products').get_json()['products']
    assert products[0] == {'id': 'p_1', 'name': 'Linen apron', 'description': 'Stonewashed linen, adjustable straps.', 'price': 3200,
                           'currency': 'USD', 'imageUrl': ''}
    assert client.get('/api/kit/config').get_json()['payments'] == {'provider': 'test', 'mode': 'products', 'price': None, 'currency': 'USD', 'label': None}


def test_kit_config_products_replace_the_list_and_images_become_absolute(client, kit):
    kit.use_case('fundraising')
    kit.config({'products': [{'id': 'gift', 'name': 'Gift', 'price': 1000, 'currency': 'gbp', 'image': '/themes/clinic.jpg'},
                             {'id': 'free', 'name': 'Free', 'price': 0}, {'name': 'No id', 'price': 5}]})
    products = client.get('/api/kit/products').get_json()['products']
    assert products == [{'id': 'gift', 'name': 'Gift', 'description': '', 'price': 1000, 'currency': 'GBP', 'imageUrl': 'http://localhost/themes/clinic.jpg'}]


def test_orders_with_test_payments(client, kit):
    kit.use_case('live-shopping')
    assert client.post('/api/kit/orders', json={'productId': 'nope', 'name': 'J', 'email': 'j@example.com'}).status_code == 404
    for quantity in (0, 11, True, 2.5, 'two'):
        res = client.post('/api/kit/orders', json={'productId': 'p_1', 'quantity': quantity, 'name': 'J', 'email': 'j@example.com'})
        assert res.status_code == 422, quantity
    assert client.post('/api/kit/orders', json={'productId': 'p_1', 'name': '', 'email': 'j@example.com'}).status_code == 422
    assert client.post('/api/kit/orders', json={'productId': 'p_1', 'name': 'J', 'email': ''}).status_code == 422
    res = client.post('/api/kit/orders', json={'productId': 'p_1', 'quantity': '3', 'name': 'Jordan Reyes', 'email': 'Jordan@Example.com'})
    assert res.status_code == 201
    j = res.get_json()
    o = j['order']
    assert o['status'] == 'paid' and o['quantity'] == 3 and o['amount'] == 9600 and o['currency'] == 'USD' and o['paidAt']
    assert o['buyerEmail'] == 'jordan@example.com' and o['productName'] == 'Linen apron' and 'checkoutUrl' not in j
    assert len(j['orderToken']) >= 43
    oid = o['id']
    assert client.get(f'/api/kit/orders/{oid}', headers={'X-Order-Token': 'wrong'}).status_code == 404
    assert client.get(f'/api/kit/orders/{oid}').status_code == 404
    assert client.get(f'/api/kit/orders/{oid}', headers={'X-Order-Token': j['orderToken']}).get_json()['order']['id'] == oid
    assert j['orderToken'] not in str(store.rows('SELECT * FROM orders'))
    host_login(client)
    orders = client.get('/api/kit/host/overview').get_json()['orders']
    assert orders[0]['id'] == oid and len(orders) == 3  # with the two paid sample orders of demo mode


def test_orders_are_refused_when_nothing_is_sold(client):
    assert client.post('/api/kit/orders', json={'productId': 'p_1', 'name': 'J', 'email': 'j@example.com'}).status_code == 404


def test_stripe_checkout_for_an_order(client, kit, http):
    kit.use_case('live-shopping')
    kit.stripe()
    res = client.post('/api/kit/orders', json={'productId': 'p_2', 'quantity': 2, 'name': 'Jordan', 'email': 'jordan@example.com'})
    assert res.status_code == 201
    j = res.get_json()
    assert j['order']['status'] == 'unpaid' and j['checkoutUrl'].startswith('https://checkout.stripe.com/')
    form = form_of(http.sent('checkout/sessions'))
    assert form['line_items[0][quantity]'] == '2' and form['line_items[0][price_data][unit_amount]'] == '1800'
    assert form['metadata[order_id]'] == j['order']['id'] and form['success_url'] == f"http://localhost/?order={j['order']['id']}"
    kit.paid = True
    got = client.get(f"/api/kit/orders/{j['order']['id']}", headers={'X-Order-Token': j['orderToken']}).get_json()['order']
    assert got['status'] == 'paid'


def test_sample_bookings_of_paid_use_cases_are_paid(client, kit):
    kit.use_case('paid-sessions')
    host_login(client)
    bookings = [b for u in client.get('/api/kit/host/overview').get_json()['upcoming'] for b in u['bookings']]
    assert bookings and all(b['paymentStatus'] == 'paid' and b['amount'] == 2500 for b in bookings)
