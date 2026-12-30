// Kit API 1.1 on the phone: paying a booking, products, orders, the silent observer, and the 402 answers
// (payment_required, plan_required). Plus the objects and what is kept on the phone.
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:meethour_starter_kit/api/kit_api.dart';
import 'package:meethour_starter_kit/api/models.dart';
import 'package:meethour_starter_kit/kit/fill.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';

import 'support.dart';

Map<String, dynamic> paidBooking(String paymentStatus) => {
      'id': 'b_1',
      'sessionId': 's_1',
      'name': 'Jordan Reyes',
      'email': 'jordan@example.com',
      'notes': '',
      'status': 'booked',
      'paymentStatus': paymentStatus,
      'amount': 2500,
      'currency': 'USD',
    };

Map<String, dynamic> order(String status, {int quantity = 1}) => {
      'id': 'o_9xk2',
      'productId': 'p_1',
      'productName': 'Linen apron',
      'quantity': quantity,
      'amount': 3200 * quantity,
      'currency': 'USD',
      'buyerName': 'Jordan Reyes',
      'buyerEmail': 'jordan@example.com',
      'status': status,
      'createdAt': '2026-12-30T10:00:00Z',
      'paidAt': status == 'paid' ? '2026-12-30T10:00:01Z' : null,
    };

void main() {
  group('paying a booking', () {
    test('test payments: POST /pay with the booking token, paid at once, no checkout page', () async {
      final server = FakeServer({'POST /api/kit/bookings/b_1/pay': (c) => {'booking': paidBooking('paid')}});
      final r = await server.api().pay('b_1', 'tok_1');
      final call = server.calls.single;
      expect(call.request.headers['X-Booking-Token'], 'tok_1');
      expect(call.request.headers.containsKey('X-Host-Code'), isFalse);
      expect(call.body, isEmpty); // no returnUrl: Stripe sends the guest back to the kit's own page
      expect(r.booking.isPaid, isTrue);
      expect(r.booking.needsPayment, isFalse);
      expect(r.checkoutUrl, isNull);
    });

    test('Stripe: the answer carries the Checkout page', () async {
      final server = FakeServer({
        'POST /api/kit/bookings/b_1/pay': (c) => {'booking': paidBooking('unpaid'), 'checkoutUrl': 'https://checkout.stripe.com/c/pay/cs_test_1'},
      });
      final r = await server.api().pay('b_1', 'tok_1', returnUrl: 'http://localhost:3000/visit/b_1/waiting');
      expect(server.calls.single.body, {'returnUrl': 'http://localhost:3000/visit/b_1/waiting'});
      expect(r.booking.needsPayment, isTrue);
      expect(r.checkoutUrl, 'https://checkout.stripe.com/c/pay/cs_test_1');
    });

    test('joining before paying: 402 payment_required', () async {
      final api = KitApi('http://kit.test',
          client: MockClient((_) async => http.Response(jsonEncode({'error': 'payment_required', 'message': 'Please pay to join.'}), 402)));
      await expectLater(
        api.join('b_1', 'tok_1'),
        throwsA(isA<KitApiException>()
            .having((e) => e.isPaymentRequired, 'payment required', isTrue)
            .having((e) => e.isPlanRequired, 'plan required', isFalse)
            .having((e) => e.status, 'status', 402)
            .having((e) => e.message, 'message', 'Please pay to join.')),
      );
    });

    test('402 plan_required is not a payment', () async {
      final api = KitApi('http://kit.test',
          client: MockClient((_) async => http.Response(
              jsonEncode({'error': 'plan_required', 'plan': 'webinar', 'message': 'This needs the Meet Hour Webinar plan.'}), 402)));
      await expectLater(
        api.hostJoin('s_1'),
        throwsA(isA<KitApiException>()
            .having((e) => e.isPlanRequired, 'plan required', isTrue)
            .having((e) => e.isPaymentRequired, 'payment required', isFalse)
            .having((e) => e.plan, 'plan', 'webinar')),
      );
    });
  });

  group('products and orders', () {
    test('GET /products', () async {
      final server = FakeServer({
        'GET /api/kit/products': (_) => {
              'products': [
                {'id': 'p_1', 'name': 'Linen apron', 'description': 'Stonewashed linen.', 'price': 3200, 'currency': 'USD', 'imageUrl': ''},
                {'id': 'p_2', 'name': 'Ceramic mug', 'description': '', 'price': 1800, 'currency': 'USD', 'imageUrl': 'https://cdn.example/mug.jpg'},
              ],
            },
      });
      final products = await server.api().products();
      expect(products.map((p) => p.id), ['p_1', 'p_2']);
      expect(products.first.price, 3200);
      expect(products.last.imageUrl, 'https://cdn.example/mug.jpg');
    });

    test('POST /orders: product, quantity, name and e-mail; test payments answer it paid with its token', () async {
      final server = FakeServer({'POST /api/kit/orders': (c) => (201, {'order': order('paid', quantity: 2), 'orderToken': 'ot_secret'})});
      final r = await server.api().createOrder(productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com');
      final call = server.calls.single;
      expect(call.body, {'productId': 'p_1', 'quantity': 2, 'name': 'Jordan Reyes', 'email': 'jordan@example.com'});
      expect(call.request.headers.containsKey('X-Booking-Token'), isFalse);
      expect(r.orderToken, 'ot_secret');
      expect(r.order.isPaid, isTrue);
      expect(r.order.amount, 6400);
      expect(r.checkoutUrl, isNull);
    });

    test('POST /orders with Stripe: unpaid, with the Checkout page', () async {
      final server = FakeServer({
        'POST /api/kit/orders': (c) => (201, {'order': order('unpaid'), 'orderToken': 'ot_1', 'checkoutUrl': 'https://checkout.stripe.com/c/pay/cs_test_2'}),
      });
      final r = await server.api().createOrder(productId: 'p_1', name: 'Jordan', email: 'j@example.com');
      expect(server.calls.single.body['quantity'], 1);
      expect(r.order.isPaid, isFalse);
      expect(r.checkoutUrl, 'https://checkout.stripe.com/c/pay/cs_test_2');
    });

    test('GET /orders/{id} sends X-Order-Token', () async {
      final server = FakeServer({'GET /api/kit/orders/o_9xk2': (c) => {'order': order('paid')}});
      final api = server.api()..hostCode = 'demo';
      final o = await api.order('o_9xk2', 'ot_secret');
      final req = server.calls.single.request;
      expect(req.headers['X-Order-Token'], 'ot_secret');
      expect(req.headers.containsKey('X-Host-Code'), isFalse);
      expect(o.isPaid, isTrue);
      expect(o.paidAt!.toUtc(), DateTime.utc(2026, 12, 30, 10, 0, 1));
    });

    test('an unknown product: 404 with the server message', () async {
      final server = FakeServer({'POST /api/kit/orders': (c) => (404, {'error': 'not_found', 'message': 'This product is not available.'})});
      await expectLater(server.api().createOrder(productId: 'nope', name: 'J', email: 'j@example.com'),
          throwsA(isA<KitApiException>().having((e) => e.message, 'message', 'This product is not available.')));
    });
  });

  group('silent observer', () {
    test('POST /host/sessions/{id}/observe with the host code: a join with role observer', () async {
      final server = FakeServer({
        'POST /api/kit/host/sessions/s_1/observe': (c) => {
              'join': {
                'domain': 'meethour.io',
                'meetingId': 'MHR1',
                'jwt': '',
                'passcode': 'p',
                'displayName': 'Quality reviewer (observer)',
                'role': 'observer',
                'demo': true,
                'observerVisible': true,
                'conference': {
                  'toolbar': ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup'],
                  'config': {'prejoinPageEnabled': true},
                  'featureFlags': {'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false},
                },
              },
            },
      });
      final api = server.api()..hostCode = 'demo';
      final j = await api.observe('s_1');
      expect(server.calls.single.request.headers['X-Host-Code'], 'demo');
      expect(server.calls.single.body, isEmpty);
      expect(j.isObserver, isTrue);
      expect(j.isHost, isFalse);
      expect(j.observerVisible, isTrue);
      expect(j.conference.toolbar, contains('hangup'));
    });

    test('a use case without observer: 404', () async {
      final server = FakeServer({'POST /api/kit/host/sessions/s_1/observe': (c) => (404, {'error': 'not_found', 'message': 'This kit has no silent observer.'})});
      await expectLater((server.api()..hostCode = 'demo').observe('s_1', name: 'Sam'),
          throwsA(isA<KitApiException>().having((e) => e.status, 'status', 404)));
      expect(server.calls.single.body, {'name': 'Sam'});
    });
  });

  group('objects', () {
    test('bookings without payment fields (1.0 servers) have nothing to pay', () {
      final b = Booking.fromJson({'id': 'b', 'status': 'booked'});
      expect(b.paymentStatus, 'none');
      expect(b.needsPayment, isFalse);
      expect(b.isPaid, isFalse);
      final unpaid = Booking.fromJson(paidBooking('unpaid'));
      expect(unpaid.needsPayment, isTrue);
      expect(unpaid.amount, 2500);
      expect(unpaid.currency, 'USD');
    });

    test('config payments', () {
      expect(ServerConfig.fromJson(configAnswer()).payments, isNull);
      final paid = ServerConfig.fromJson(configAnswer(payments: bookingPayments())).payments!;
      expect(paid.isTest, isTrue);
      expect(paid.sellsBookings, isTrue);
      expect(paid.price, 2500);
      expect(paid.label, 'Seat');
      final shop = ServerConfig.fromJson(configAnswer(payments: productPayments(provider: 'stripe'))).payments!;
      expect(shop.isTest, isFalse);
      expect(shop.sellsProducts, isTrue);
      expect(shop.price, 0);
      expect(shop.label, '');
    });

    test('host overview orders', () {
      final o = HostOverview.fromJson({'waiting': [], 'upcoming': [], 'events': [], 'orders': [order('paid'), order('unpaid')], 'mode': 'demo'});
      expect(o.orders.map((x) => x.status), ['paid', 'unpaid']);
      expect(HostOverview.fromJson({'mode': 'demo'}).orders, isEmpty);
    });

    test('money in minor units', () {
      expect(formatMoney(2500, 'USD'), r'$25.00');
      expect(formatMoney(320000, 'usd'), r'$3,200.00');
      expect(formatMoney(1999, 'EUR'), '€19.99');
      expect(formatMoney(1500, 'JPY'), '¥1,500');
      expect(formatMoney(5, ''), r'$0.05');
    });
  });

  group('kept on the phone', () {
    test('orders, newest first, with their tokens', () async {
      final store = MemoryKitStore();
      final orders = SavedOrders(store);
      var told = 0;
      orders.addListener(() => told++);
      await orders.save(SavedOrder(id: 'o_1', token: 't1', createdAt: DateTime.now().subtract(const Duration(minutes: 5))));
      await orders.save(SavedOrder(id: 'o_2', token: 't2', createdAt: DateTime.now()));
      await orders.save(SavedOrder(id: 'o_old', token: 't0', createdAt: DateTime.now().subtract(const Duration(days: 40))));
      await orders.save(SavedOrder(id: 'o_3', token: 't3', createdAt: DateTime.now().add(const Duration(seconds: 1))));
      expect((await orders.all()).map((o) => o.id), ['o_3', 'o_2', 'o_1']);
      expect((await orders.all()).last.token, 't1');
      expect(told, 4);
    });

    test('a booking keeps the e-mail for the shop form', () async {
      final saved = SavedBookings(MemoryKitStore());
      await saved.save(SavedBooking(id: 'b1', token: 't1', title: 'Visit', startsAt: DateTime.now().add(const Duration(hours: 1)), name: 'Jordan', email: 'j@example.com'));
      expect((await saved.all()).single.email, 'j@example.com');
      expect(SavedBooking.fromJson({'id': 'b', 'token': 't'})!.email, ''); // saved by an older app
    });
  });
}
