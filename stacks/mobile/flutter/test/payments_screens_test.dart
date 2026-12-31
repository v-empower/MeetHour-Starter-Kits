// Screens of kit API 1.1: the payment step of paid bookings, the shop (buy and give), the host's orders, the silent
// observer, the plan badge, white-label, and the 402 answers.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meet_hour/meet_hour.dart';
import 'package:meethour_starter_kit/api/models.dart';
import 'package:meethour_starter_kit/app_state.dart';
import 'package:meethour_starter_kit/meeting/join_options.dart';
import 'package:meethour_starter_kit/screens/book_screen.dart';
import 'package:meethour_starter_kit/screens/host_screen.dart';
import 'package:meethour_starter_kit/screens/host_session_screen.dart';
import 'package:meethour_starter_kit/screens/shop.dart';
import 'package:meethour_starter_kit/screens/visit_screen.dart';
import 'package:meethour_starter_kit/screens/waiting_screen.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';

import 'support.dart';

const start = '2030-01-07T09:00:00.000Z';

Map<String, dynamic> session(String id, {String title = 'Evening class', int seatsLeft = 4}) =>
    {'id': id, 'title': title, 'kind': 'group', 'startsAt': start, 'durationMin': 30, 'capacity': 12, 'seatsLeft': seatsLeft, 'status': 'scheduled', 'hasMeeting': false};

Map<String, dynamic> booking(String paymentStatus, {String status = 'booked'}) => {
      'id': 'b_1',
      'sessionId': 's_1',
      'name': 'Jordan Reyes',
      'email': 'jordan@example.com',
      'notes': '',
      'status': status,
      'paymentStatus': paymentStatus,
      'amount': 2500,
      'currency': 'USD',
    };

Map<String, dynamic> join({String role = 'guest', bool observerVisible = false, Map<String, bool> flags = const {'tile-view.enabled': true}}) => {
      'join': {
        'domain': 'meethour.io',
        'meetingId': 'MHR1',
        'jwt': '',
        'passcode': 'p',
        'displayName': role == 'observer' ? 'Quality reviewer (observer)' : 'Jordan Reyes',
        'role': role,
        'demo': true,
        if (role == 'observer') 'observerVisible': observerVisible,
        'expiresAt': '2030-01-07T09:10:00Z',
        'conference': {'toolbar': <String>['hangup'], 'config': {'prejoinPageEnabled': true}, 'featureFlags': flags},
      },
    };

final products = {
  'products': [
    {'id': 'p_1', 'name': 'Linen apron', 'description': 'Stonewashed linen.', 'price': 3200, 'currency': 'USD', 'imageUrl': ''},
    {'id': 'p_2', 'name': 'Ceramic mug', 'description': 'Hand-glazed, 350 ml.', 'price': 1800, 'currency': 'USD', 'imageUrl': ''},
  ],
};

Map<String, dynamic> order(String status, {int quantity = 1, String id = 'o_1'}) => {
      'id': id,
      'productId': 'p_1',
      'productName': 'Linen apron',
      'quantity': quantity,
      'amount': 3200 * quantity,
      'currency': 'USD',
      'buyerName': 'Jordan Reyes',
      'buyerEmail': 'jordan@example.com',
      'status': status,
      'createdAt': '2030-01-07T09:00:00Z',
      'paidAt': null,
    };

Map<String, dynamic> overview({List<Object> orders = const [], List<Object>? upcoming}) => {
      'waiting': <Object>[],
      'upcoming': upcoming ?? [{'session': session('s_1', title: 'Call with Priya'), 'bookings': <Object>[]}],
      'events': <Object>[],
      'orders': orders,
      'mode': 'demo',
    };

KitServices online(KitServices s, {Map<String, dynamic>? payments}) {
  s.server.value = ServerOnline(ServerConfig.fromJson(configAnswer(payments: payments)));
  return s;
}

Future<void> settle(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 300));
  await tester.pump(const Duration(milliseconds: 300));
}

void main() {
  group('paid bookings', () {
    testWidgets('the booking form shows the price', (tester) async {
      final server = FakeServer({'GET /api/kit/sessions': (_) => {'sessions': [session('s_1')]}});
      final services = online(fakeServices(fakeKit(useCase: 'paid-calls'), server), payments: bookingPayments());
      await pumpScreen(tester, services, const BookScreen());
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('book-price')));
      expect(find.text(r'Seat · $25.00'), findsOneWidget);

      // Not in use cases without payments.
      final plain = online(fakeServices(fakeKit(useCase: 'classroom'), server));
      await pumpScreen(tester, plain, const BookScreen());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('book-price')), findsNothing);
    });

    testWidgets('unpaid: the payment step instead of Join; test payment pays at once, then Join opens the meeting', (tester) async {
      var paid = false;
      final launcher = FakeLauncher();
      final checkout = FakeCheckout();
      final server = FakeServer({
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking(paid ? 'paid' : 'unpaid'), 'session': session('s_1')},
        'POST /api/kit/bookings/b_1/pay': (_) {
          paid = true;
          return {'booking': booking('paid')};
        },
        'POST /api/kit/bookings/b_1/join': (_) => paid ? join() : (402, {'error': 'payment_required', 'message': 'Please pay to join.'}),
      });
      final services = online(fakeServices(fakeKit(useCase: 'paid-calls'), server, launcher: launcher, checkout: checkout), payments: bookingPayments());
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)));
      await settle(tester);

      expect(find.text('Payment'), findsOneWidget);
      expect(find.text(r'$25.00'), findsOneWidget);
      expect(find.text('Seat'), findsOneWidget);
      expect(find.text('Not paid yet'), findsOneWidget);
      expect(find.text('Test payment: no money is taken.'), findsOneWidget);
      expect(find.text('Please pay to join.'), findsWidgets);
      expect(find.text(r'Pay $25.00'), findsOneWidget);
      expect(find.text("I'm here"), findsNothing); // no Join while unpaid

      await tester.tap(find.text(r'Pay $25.00'));
      await settle(tester);
      expect(server.called('POST', '/api/kit/bookings/b_1/pay').single.request.headers['X-Booking-Token'], 'tok_1');
      expect(checkout.opened, isEmpty); // test payments need no browser
      expect(find.text('Paid'), findsOneWidget);
      expect(find.text(r'Pay $25.00'), findsNothing);

      await tester.tap(find.text("I'm here")); // the use case's Join button
      await settle(tester);
      expect(find.byType(VisitScreen), findsOneWidget);
      expect(launcher.opened.single.meetingId, 'MHR1');
    });

    testWidgets('Stripe: opens Checkout in the browser; back in the app the booking is read again and is paid', (tester) async {
      var paid = false;
      final checkout = FakeCheckout();
      final server = FakeServer({
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking(paid ? 'paid' : 'unpaid'), 'session': session('s_1')},
        'POST /api/kit/bookings/b_1/pay': (_) => {'booking': booking('unpaid'), 'checkoutUrl': 'https://checkout.stripe.com/c/pay/cs_test_1'},
      });
      final services = online(fakeServices(fakeKit(useCase: 'paid-calls'), server, checkout: checkout), payments: bookingPayments(provider: 'stripe'));
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)));
      await settle(tester);
      expect(find.text('Test payment: no money is taken.'), findsNothing);

      await tester.tap(find.text(r'Pay $25.00'));
      await settle(tester);
      expect(checkout.opened.single.toString(), 'https://checkout.stripe.com/c/pay/cs_test_1');
      expect(find.text('Back from payment? Refresh to see it.'), findsOneWidget);
      expect(find.text('Not paid yet'), findsOneWidget);

      paid = true; // Stripe took the payment
      final reads = server.called('GET', '/api/kit/bookings/b_1').length;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await settle(tester);
      expect(server.called('GET', '/api/kit/bookings/b_1').length, greaterThan(reads));
      expect(find.text('Paid'), findsOneWidget);
      expect(find.text("I'm here"), findsOneWidget);
    });

    testWidgets('the payment page cannot open: says so with the address', (tester) async {
      final checkout = FakeCheckout()..result = false;
      final server = FakeServer({
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking('unpaid'), 'session': session('s_1')},
        'POST /api/kit/bookings/b_1/pay': (_) => {'booking': booking('unpaid'), 'checkoutUrl': 'https://checkout.stripe.com/c/pay/cs_test_1'},
      });
      final services = online(fakeServices(fakeKit(useCase: 'paid-calls'), server, checkout: checkout), payments: bookingPayments(provider: 'stripe'));
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)));
      await settle(tester);
      await tester.tap(find.text(r'Pay $25.00'));
      await settle(tester);
      expect(find.textContaining('The payment page could not open: https://checkout.stripe.com'), findsOneWidget);
    });

    testWidgets('joining unpaid (402 payment_required) takes the guest to the payment step', (tester) async {
      final launcher = FakeLauncher();
      final server = FakeServer({
        'POST /api/kit/bookings/b_1/join': (_) => (402, {'error': 'payment_required', 'message': 'Please pay to join.'}),
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking('unpaid'), 'session': session('s_1')},
      });
      final services = online(fakeServices(fakeKit(useCase: 'paid-calls'), server, launcher: launcher), payments: bookingPayments());
      await pumpScreen(tester, services, const VisitScreen(bookingId: 'b_1', token: 'tok_1'));
      await tester.pumpAndSettle();
      expect(find.byType(WaitingScreen), findsOneWidget);
      expect(find.text(r'Pay $25.00'), findsOneWidget);
      expect(launcher.opened, isEmpty);
    });

    testWidgets('admit use cases do not go in while unpaid, even when let in', (tester) async {
      final server = FakeServer({
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking('unpaid', status: 'admitted'), 'session': session('s_1')},
      });
      final services = online(fakeServices(fakeKit(), server), payments: bookingPayments()); // harbor-visits: admit
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)));
      await settle(tester);
      expect(find.byType(VisitScreen), findsNothing);
      expect(find.text(r'Pay $25.00'), findsOneWidget);
    });
  });

  group('shop', () {
    testWidgets('home lists the products; buying asks name, e-mail (from the booking) and quantity; test payment: paid', (tester) async {
      final store = MemoryKitStore();
      await SavedBookings(store).save(SavedBooking(
          id: 'b_7', token: 't7', title: 'Live show', startsAt: DateTime.now().add(const Duration(hours: 1)), name: 'Jordan Reyes', email: 'jordan@example.com'));
      final server = FakeServer({
        'GET /api/kit/config': (_) => configAnswer(payments: productPayments()),
        'GET /api/kit/products': (_) => products,
        'POST /api/kit/orders': (c) => (201, {'order': order('paid', quantity: c.body['quantity'] as int), 'orderToken': 'ot_1'}),
        'GET /api/kit/orders/o_1': (c) => c.request.headers['X-Order-Token'] == 'ot_1' ? {'order': order('paid', quantity: 2)} : (404, {'error': 'not_found', 'message': 'Not found.'}),
      });
      final services = fakeServices(fakeKit(useCase: 'harbor-shop'), server, store: store);
      await pumpApp(tester, services);

      await tester.scrollUntilVisible(find.byKey(const ValueKey('product-p_2')), 300);
      expect(find.text('Shop'), findsOneWidget);
      expect(find.text('Linen apron'), findsOneWidget);
      expect(find.text('Stonewashed linen.'), findsOneWidget);
      expect(find.text(r'$32.00'), findsOneWidget);
      expect(find.text(r'$18.00'), findsOneWidget);
      expect(find.text('Test payment: no money is taken.'), findsOneWidget);

      await tester.ensureVisible(find.byKey(const ValueKey('product-p_1')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byKey(const ValueKey('product-p_1')), matching: find.text('Buy')));
      await tester.pumpAndSettle();
      expect(find.byType(BuyForm), findsOneWidget);
      expect(find.widgetWithText(TextFormField, 'Jordan Reyes'), findsOneWidget);
      expect(find.widgetWithText(TextFormField, 'jordan@example.com'), findsOneWidget);
      expect(find.text('Quantity'), findsOneWidget);
      await tester.tap(find.byTooltip('More'));
      await tester.pump();
      expect(find.text(r'Buy · $64.00'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('order-submit')));
      await tester.pumpAndSettle();

      final post = server.called('POST', '/api/kit/orders').single;
      expect(post.body, {'productId': 'p_1', 'quantity': 2, 'name': 'Jordan Reyes', 'email': 'jordan@example.com'});
      expect(find.text('Thank you! Your order is paid.'), findsOneWidget);
      expect((await SavedOrders(store).all()).single.token, 'ot_1');

      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      // The order made on this phone, read back with its token.
      await tester.scrollUntilVisible(find.byKey(const ValueKey('order-o_1')), 200);
      expect(find.text('Linen apron × 2'), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('order-o_1')), matching: find.text('Paid')), findsOneWidget);
      expect(server.called('GET', '/api/kit/orders/o_1'), isNotEmpty);
    });

    testWidgets('Stripe: the order opens Checkout; back in the app it is read again', (tester) async {
      var paid = false;
      final checkout = FakeCheckout();
      final server = FakeServer({
        'GET /api/kit/products': (_) => products,
        'POST /api/kit/orders': (c) => (201, {'order': order('unpaid'), 'orderToken': 'ot_1', 'checkoutUrl': 'https://checkout.stripe.com/c/pay/cs_test_2'}),
        'GET /api/kit/orders/o_1': (_) => {'order': order(paid ? 'paid' : 'unpaid')},
      });
      final services = online(fakeServices(fakeKit(useCase: 'harbor-shop'), server, checkout: checkout), payments: productPayments(provider: 'stripe'));
      await pumpScreen(tester, services, const SingleChildScrollView(child: ShopSection()));
      await settle(tester);
      expect(find.text('Test payment: no money is taken.'), findsNothing);

      await tester.tap(find.descendant(of: find.byKey(const ValueKey('product-p_1')), matching: find.text('Buy')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField).first, 'Sam Okafor');
      await tester.enterText(find.byType(TextFormField).last, 'sam@example.com');
      await tester.tap(find.byKey(const ValueKey('order-submit')));
      await tester.pumpAndSettle();
      expect(checkout.opened.single.host, 'checkout.stripe.com');
      expect(find.text('Back from payment? Refresh to see it.'), findsOneWidget);
      expect(find.text('Not paid yet'), findsWidgets);

      paid = true;
      await tester.tap(find.text('Refresh').last);
      await tester.pumpAndSettle();
      expect(find.text('Thank you! Your order is paid.'), findsOneWidget);
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.descendant(of: find.byKey(const ValueKey('order-o_1')), matching: find.text('Paid')), findsOneWidget);
    });

    testWidgets('fundraising says Give', (tester) async {
      final server = FakeServer({
        'GET /api/kit/products': (_) => {'products': [{'id': 'd_10', 'name': 'Give \$10', 'description': 'Every gift helps.', 'price': 1000, 'currency': 'USD'}]},
      });
      final services = online(fakeServices(fakeKit(useCase: 'harbor-give'), server), payments: productPayments());
      await pumpScreen(tester, services, const SingleChildScrollView(child: ShopSection()));
      await settle(tester);
      expect(find.text('Give'), findsNWidgets(2)); // the title and the button
      await tester.tap(find.widgetWithText(FilledButton, 'Give'));
      await tester.pumpAndSettle();
      expect(find.text(r'Give · $10.00'), findsOneWidget);
    });

    testWidgets('the name and e-mail are required', (tester) async {
      final server = FakeServer({'GET /api/kit/products': (_) => products});
      final services = online(fakeServices(fakeKit(useCase: 'harbor-shop'), server), payments: productPayments());
      await pumpScreen(tester, services, const SingleChildScrollView(child: ShopSection()));
      await settle(tester);
      await tester.tap(find.descendant(of: find.byKey(const ValueKey('product-p_1')), matching: find.text('Buy')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('order-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Please enter your name.'), findsOneWidget);
      expect(find.text('Please enter a valid e-mail address.'), findsOneWidget);
      expect(server.called('POST', '/api/kit/orders'), isEmpty);
    });

    testWidgets('use cases without a shop show none', (tester) async {
      final server = FakeServer({'GET /api/kit/config': (_) => configAnswer()});
      await pumpApp(tester, fakeServices(fakeKit(), server));
      expect(find.byType(ShopSection), findsNothing);
      expect(server.called('GET', '/api/kit/products'), isEmpty);
    });
  });

  group('host', () {
    testWidgets('orders tab and the plan badge for a use case that sells (webinar plan)', (tester) async {
      final server = FakeServer({
        'GET /api/kit/host/overview': (_) => overview(orders: [order('paid', quantity: 2), order('unpaid', id: 'o_2')]),
      });
      final services = online(fakeServices(fakeKit(useCase: 'harbor-shop'), server, store: MemoryKitStore({'kit-host-code': 'demo'})), payments: productPayments());
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('plan-badge')), findsOneWidget);
      expect(find.text('Needs the Meet Hour Webinar plan in live mode'), findsOneWidget);

      await tester.tap(find.widgetWithText(Tab, 'Orders'));
      await tester.pumpAndSettle();
      expect(find.text('Linen apron × 2'), findsOneWidget);
      expect(find.textContaining('Jordan Reyes · jordan@example.com'), findsNWidgets(2));
      expect(find.text(r'$64.00'), findsOneWidget);
      expect(find.text(r'Paid: $64.00 (1 of 2)'), findsOneWidget);
      expect(find.text('Not paid yet'), findsOneWidget);
    });

    testWidgets('no orders tab, no plan badge, no observe button in a plain use case', (tester) async {
      final server = FakeServer({'GET /api/kit/host/overview': (_) => overview()});
      final services = online(fakeServices(fakeKit(), server, store: MemoryKitStore({'kit-host-code': 'demo'})));
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      expect(find.widgetWithText(Tab, 'Orders'), findsNothing);
      expect(find.byKey(const ValueKey('plan-badge')), findsNothing);
      expect(find.text('Observe silently'), findsNothing);
      expect(find.text('Call with Priya'), findsOneWidget);
    });

    testWidgets('paid bookings show paid or not next to the guest', (tester) async {
      final server = FakeServer({
        'GET /api/kit/host/overview': (_) => overview(upcoming: [
              {'session': session('s_1'), 'bookings': [booking('paid'), {...booking('unpaid'), 'id': 'b_2', 'name': 'Sam Okafor'}]},
            ]),
      });
      final services = online(fakeServices(fakeKit(useCase: 'paid-calls'), server, store: MemoryKitStore({'kit-host-code': 'demo'})), payments: bookingPayments());
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      expect(find.textContaining('Jordan Reyes (Paid), Sam Okafor (Not paid yet)'), findsOneWidget);
    });

    testWidgets('Observe silently: the observer join opens the SDK with invite, recording and live streaming off; demo notice', (tester) async {
      final launcher = FakeLauncher();
      final server = FakeServer({
        'GET /api/kit/host/overview': (_) => overview(),
        'POST /api/kit/host/sessions/s_1/observe': (_) => join(role: 'observer', observerVisible: true, flags: {'invite.enabled': true, 'recording.enabled': true, 'live-streaming.enabled': true}),
      });
      final services = online(fakeServices(fakeKit(useCase: 'harbor-review'), server, launcher: launcher, store: MemoryKitStore({'kit-host-code': 'demo'})));
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      expect(find.text('You watch without being shown.'), findsOneWidget);
      expect(find.text('Demo: the observer is visible to others.'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('observe-s_1')));
      await tester.pumpAndSettle();
      expect(server.called('POST', '/api/kit/host/sessions/s_1/observe').single.request.headers['X-Host-Code'], 'demo');
      expect(server.called('POST', '/api/kit/host/sessions/s_1/join'), isEmpty);
      expect(find.byType(HostSessionScreen), findsOneWidget);
      expect(find.text('Observing'), findsOneWidget);
      expect(find.text('Demo: the observer is visible to others.'), findsOneWidget);
      final opened = launcher.opened.single;
      expect(opened.isObserver, isTrue);
      final flags = buildMeetingPlan(opened).options.featureFlags;
      expect(flags[FeatureFlagEnum.INVITE_ENABLED], isFalse);
      expect(flags[FeatureFlagEnum.RECORDING_ENABLED], isFalse);
      expect(flags[FeatureFlagEnum.LIVE_STREAMING_ENABLED], isFalse);

      launcher.end(); // the meeting ends: back to the dashboard
      await tester.pumpAndSettle();
      expect(find.byType(HostSessionScreen), findsNothing);
    });

    testWidgets('live mode without the plan: 402 plan_required says which plan', (tester) async {
      final server = FakeServer({
        'POST /api/kit/host/sessions/s_1/join': (_) => (402, {'error': 'plan_required', 'plan': 'webinar', 'message': 'This needs the Meet Hour Webinar plan.'}),
      });
      final services = online(fakeServices(fakeKit(useCase: 'harbor-shop'), server));
      services.api.hostCode = 'code';
      await pumpScreen(tester, services, const HostSessionScreen(sessionId: 's_1', title: 'Live show'));
      await tester.pumpAndSettle();
      expect(find.text('This needs a Meet Hour plan'), findsOneWidget);
      expect(find.text('This needs the Meet Hour Webinar plan.'), findsOneWidget);
      expect(find.text('Needs the Meet Hour Webinar plan in live mode'), findsOneWidget);
    });
  });

  group('scheduling notes', () {
    testWidgets('demo mode: the booking says the room is made at the first join; live mode does not', (tester) async {
      final server = FakeServer({'GET /api/kit/bookings/b_1': (_) => {'booking': booking('none'), 'session': session('s_1')}});
      final services = online(fakeServices(fakeKit(useCase: 'classroom'), server));
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)));
      await settle(tester);
      expect(find.byKey(const ValueKey('demo-booked')), findsOneWidget);
      expect(find.textContaining('The video room is created when the first person joins'), findsOneWidget);

      services.server.value = ServerOnline(ServerConfig.fromJson(configAnswer(mode: 'live', hostCodeHint: null)));
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)));
      await settle(tester);
      expect(find.byKey(const ValueKey('demo-booked')), findsNothing);
    });

    testWidgets('live mode: sessions with a meeting say "Scheduled on Meet Hour" on the host dashboard', (tester) async {
      var mode = 'live';
      final server = FakeServer({
        'GET /api/kit/host/overview': (_) => {
              ...overview(upcoming: [
                {'session': {...session('s_1'), 'hasMeeting': true}, 'bookings': <Object>[]},
                {'session': {...session('s_2', title: 'Later class'), 'hasMeeting': false}, 'bookings': <Object>[]},
              ]),
              'mode': mode,
            },
      });
      final services = online(fakeServices(fakeKit(useCase: 'classroom'), server, store: MemoryKitStore({'kit-host-code': 'code'})));
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('scheduled-s_1')), findsOneWidget);
      expect(find.byKey(const ValueKey('scheduled-s_2')), findsNothing);
      expect(find.text('Scheduled on Meet Hour'), findsOneWidget);

      mode = 'demo';
      await pumpScreen(tester, services, const SizedBox());
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      expect(find.text('Scheduled on Meet Hour'), findsNothing);
    });
  });

  group('white-label', () {
    testWidgets('no Meet Hour credit line', (tester) async {
      final server = FakeServer({'GET /api/kit/config': (_) => configAnswer()});
      await pumpApp(tester, fakeServices(fakeKit(useCase: 'harbor-brand'), server));
      await tester.scrollUntilVisible(find.text('Photo: Unsplash'), 400);
      expect(find.textContaining('Meet Hour'), findsNothing);
    });
  });
}
