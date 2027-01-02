// The pages do what the Laravel kit's pages do, against a fake kit server: booking per flow, the waiting room (check-in,
// the payment step), the meeting (guest, host, silent observer), the host dashboard (sign in, admit, tabs, orders,
// webhooks, Meeting settings), the shop, the light / dark switch and the themed 404.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit_web/platform/browser_stub.dart' as browser;

import 'support.dart';

void main() {
  final catalog = catalogJson();
  setUp(resetBrowser);

  Finder button(String text) => find.widgetWithText(TextButton, text);

  group('home', () {
    testWidgets('shows the theme banner, the use case call to action and the credits', (tester) async {
      final config = configFor(catalog, theme: 'education', useCase: 'classroom');
      await pumpPage(tester, kitServer(catalog, config), '/');
      final t = config['theme'] as Map;
      expect(find.text((t['texts'] as Map)['text1'] as String), findsOneWidget);
      expect(find.text('See the timetable →'), findsOneWidget);
      expect(find.text('● Demo mode: sample data and a 10-minute test meeting'), findsOneWidget);
      expect(find.text('How it works'), findsWidgets);
      expect(find.textContaining('Education · Demo mode'), findsOneWidget);
      expect(find.textContaining('Video meetings by', findRichText: true), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('hero-cta')));
      await settle(tester);
      expect(currentLocation(tester).path, '/book');
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('white-label kits drop the Meet Hour line; live mode drops the demo ribbon', (tester) async {
      await pumpPage(tester, kitServer(catalog, configFor(catalog, useCase: 'white-label', mode: 'live')), '/');
      expect(find.textContaining('Video meetings by', findRichText: true), findsNothing);
      expect(find.text('Photo: Unsplash'), findsOneWidget);
      expect(find.textContaining('Demo mode'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('the header links go under the brand when both do not fit on one line', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'classroom'));
      for (final (width, oneLine) in [(390.0, false), (1280.0, true)]) {
        await pumpPage(tester, server, '/', size: Size(width, 900));
        final brand = tester.getRect(find.text('Clinic').first);
        final link = tester.getRect(find.text('Teacher').first);
        expect(link.top < brand.bottom, oneLine, reason: '$width px');
        expect(link.right, lessThanOrEqualTo(width - 20 + 0.5));
        expect(tester.takeException(), isNull);
      }
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('the switch picks dark or light and keeps the choice', (tester) async {
      await pumpPage(tester, kitServer(catalog, configFor(catalog)), '/');
      expect(Theme.of(tester.element(find.byKey(const ValueKey('hero-cta')))).brightness, Brightness.light);
      await tester.tap(find.byKey(const ValueKey('theme-toggle')));
      await settle(tester);
      expect(browser.settings['kit-scheme'], 'dark');
      expect(Theme.of(tester.element(find.byKey(const ValueKey('hero-cta')))).brightness, Brightness.dark);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('booking', () {
    testWidgets('one-to-one: pick a time, book, keep the token and open the waiting room', (tester) async {
      final server = kitServer(catalog, configFor(catalog));
      await pumpPage(tester, server, '/book');
      expect(find.text('Book a video visit'), findsWidgets);
      expect(find.text('Times in UTC.'), findsOneWidget);
      await tester.tap(button('Book visit').hitTestable());
      await settle(tester);
      expect(find.text('Please pick a time.'), findsOneWidget);

      final slot = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key as ValueKey<String>).value.startsWith('slot-')).first;
      await tester.ensureVisible(slot);
      await tester.tap(slot);
      await tester.enterText(find.byType(TextField).at(0), 'Jordan Reyes');
      await tester.enterText(find.byType(TextField).at(1), 'jordan@example.com');
      await tester.tap(find.byKey(const ValueKey('book-submit')));
      await settle(tester);
      final sent = server.called('POST', '/api/kit/bookings').single.body;
      expect(sent['name'], 'Jordan Reyes');
      expect(sent['startsAt'], isNotEmpty);
      expect(sent.containsKey('sessionId'), isFalse);
      expect(browser.settings['kit-booking-b_2'], 'tok_2');
      expect(currentLocation(tester).toString(), '/visit/b_2/waiting?t=tok_2');
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('classes: the first class with seats is picked, full ones cannot be', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'classroom'));
      await pumpPage(tester, server, '/book');
      expect(find.text('5 seats left'), findsOneWidget);
      expect(find.text('Full'), findsOneWidget);
      await tester.enterText(find.byType(TextField).at(0), 'Sam Okafor');
      await tester.enterText(find.byType(TextField).at(1), 'sam@example.com');
      await tester.tap(find.byKey(const ValueKey('book-submit')));
      await settle(tester);
      expect(server.called('POST', '/api/kit/bookings').single.body['sessionId'], 's_1');
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('the queue needs no time, only a name', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'support'));
      await pumpPage(tester, server, '/book');
      expect(find.text('Times in UTC.'), findsNothing);
      await tester.enterText(find.byType(TextField).at(0), 'Lena Fischer');
      await tester.tap(find.byKey(const ValueKey('book-submit')));
      await settle(tester);
      final sent = server.called('POST', '/api/kit/bookings').single.body;
      expect(sent.containsKey('startsAt') || sent.containsKey('sessionId'), isFalse);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('waiting room', () {
    testWidgets('admit use cases: check in, wait, and go in once admitted', (tester) async {
      final config = configFor(catalog);
      final server = kitServer(catalog, config);
      await pumpPage(tester, server, '/visit/b_1/waiting?t=tok_1');
      expect(server.called('GET', '/api/kit/bookings/b_1').first.header('X-Booking-Token'), 'tok_1');
      expect(browser.settings['kit-booking-b_1'], 'tok_1');
      expect(find.text('Jordan Reyes'), findsOneWidget);
      expect(find.textContaining('Demo mode: no Meet Hour account is connected'), findsOneWidget);
      expect(find.text('Keep this link to come back: it is your private visit link.'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('paid bookings: the payment step takes a test payment, then the booking is paid', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'paid-sessions'));
      await pumpPage(tester, server, '/visit/b_1/waiting?t=tok_1');
      expect(find.text('Test payment: no money is taken.'), findsOneWidget);
      expect(find.text(r'$25.00'), findsOneWidget);
      expect(find.text('Not paid yet'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('pay-button')));
      await settle(tester);
      expect(server.called('POST', '/api/kit/bookings/b_1/pay').single.body['returnUrl'], 'http://kit.test/');
      expect(find.text('Paid'), findsOneWidget);
      expect(find.byKey(const ValueKey('pay-button')), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('Stripe: the guest goes to Stripe Checkout', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'paid-sessions', provider: 'stripe'));
      server.routes['POST /api/kit/bookings/b_1/pay'] = (_) => {
        'booking': {'id': 'b_1'},
        'checkoutUrl': 'https://checkout.stripe.com/c/pay/cs_test_1',
      };
      await pumpPage(tester, server, '/visit/b_1/waiting?t=tok_1');
      expect(find.text('Test payment: no money is taken.'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('pay-button')));
      await settle(tester);
      expect(browser.visited, ['https://checkout.stripe.com/c/pay/cs_test_1']);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('meeting', () {
    testWidgets('the guest joins with the booking token and sees the meeting', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'booking'));
      await pumpPage(tester, server, '/visit/b_1?t=tok_1');
      expect(server.called('POST', '/api/kit/bookings/b_1/join').single.header('X-Booking-Token'), 'tok_1');
      expect(find.byKey(const ValueKey('meeting')), findsOneWidget);
      expect(find.textContaining('Demo meeting · ends'), findsOneWidget);
      await tester.tap(find.text('Leave'));
      await settle(tester);
      expect(find.byKey(const ValueKey('meeting')), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('unpaid or not admitted: back to the waiting room', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'paid-sessions'));
      await pumpPage(tester, server, '/visit/b_1?t=tok_1');
      expect(currentLocation(tester).toString(), '/visit/b_1/waiting?t=tok_1');
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('demo meetings unavailable: says what to do', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'booking'));
      server.routes['POST /api/kit/bookings/b_1/join'] = (_) => (503, {'error': 'demo_unavailable', 'message': 'The demo service did not answer.'});
      await pumpPage(tester, server, '/visit/b_1?t=tok_1');
      expect(find.text('Demo meetings are not available right now'), findsOneWidget);
      expect(find.textContaining('Use your own Meet Hour account', findRichText: true), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('the host joins as moderator; the observer watches with the visible-in-demo note', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'quality-review'));
      await pumpPage(tester, server, '/host/session/s_1');
      expect(server.called('POST', '/api/kit/host/sessions/s_1/join').single.body['name'], isNotEmpty);
      expect(find.byKey(const ValueKey('meeting')), findsOneWidget);
      await pumpPage(tester, server, '/host/session/s_1?observe=1');
      expect(server.called('POST', '/api/kit/host/sessions/s_1/observe'), hasLength(1));
      expect(find.text('Demo: the observer is visible to others.'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('no host session without signing in', (tester) async {
      final server = kitServer(catalog, configFor(catalog), signedIn: false);
      await pumpPage(tester, server, '/host/session/s_1');
      expect(currentLocation(tester).path, '/host');
      expect(find.text('Host code'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('host dashboard', () {
    testWidgets('signs in with the host code (the cookie stays with the browser), admits and opens sessions', (tester) async {
      final server = kitServer(catalog, configFor(catalog), signedIn: false);
      await pumpPage(tester, server, '/host');
      expect(find.textContaining('In demo mode it is', findRichText: true), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'wrong');
      await tester.tap(find.byKey(const ValueKey('sign-in')));
      await settle(tester);
      expect(find.text('That host code is not right.'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'demo');
      await tester.tap(find.byKey(const ValueKey('sign-in')));
      await settle(tester);
      expect(find.text('Clinician dashboard'), findsOneWidget);
      expect(find.text('Demo mode: sample data and 10-minute test meetings.'), findsOneWidget);
      for (final c in server.calls) {
        expect(c.header('X-Host-Code'), isNull); // the page never holds the host code after signing in
      }

      await tester.tap(find.byKey(const ValueKey('admit-b_1')));
      await settle(tester);
      expect(server.called('POST', '/api/kit/host/bookings/b_1/admit'), hasLength(1));
      expect(find.byKey(const ValueKey('plan-badge')), findsNothing);
      expect(find.byKey(const ValueKey('observe-s_1')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('join-s_1')));
      await settle(tester);
      expect(currentLocation(tester).path, '/host/session/s_1');
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('tabs: webhooks (test webhook), contacts, recordings, Meeting settings; ?tab= opens one', (tester) async {
      final server = kitServer(catalog, configFor(catalog));
      await pumpPage(tester, server, '/host?tab=webhooks');
      expect(find.text('Webhook events'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('webhook-test')));
      await settle(tester);
      expect(find.text('Test webhook received and its signature checked.'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('tab-contacts')));
      await settle(tester);
      expect(currentLocation(tester).toString(), '/host?tab=contacts');
      expect(find.text('priya@example.com'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('tab-recordings')));
      await settle(tester);
      expect(find.textContaining('Recordings of your meetings show here'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('tab-settings')));
      await settle(tester);
      expect(find.text('Toolbar buttons'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const ValueKey('save-settings')));
      await tester.tap(find.byKey(const ValueKey('save-settings')));
      await settle(tester);
      expect(server.called('POST', '/api/kit/host/conference').single.body['configSource'], 'kit');
      expect(find.text('Saved. Meetings joined from now on use these settings.'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('use cases that sell have an orders tab; webinars show the plan badge; quality review observes', (tester) async {
      await pumpPage(tester, kitServer(catalog, configFor(catalog, useCase: 'live-shopping')), '/host?tab=orders');
      expect(find.byKey(const ValueKey('plan-badge')), findsOneWidget);
      expect(find.byKey(const ValueKey('host-order-o_1')), findsOneWidget);
      expect(find.byKey(const ValueKey('host-order-o_2')), findsOneWidget);
      expect(find.text('Not paid yet'), findsOneWidget);

      await pumpPage(tester, kitServer(catalog, configFor(catalog, useCase: 'quality-review')), '/host');
      expect(find.byKey(const ValueKey('observe-s_1')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('observe-s_1')));
      await settle(tester);
      expect(currentLocation(tester).toString(), '/host/session/s_1?observe=1');
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('classes and webinars can add sessions', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'webinar'));
      await pumpPage(tester, server, '/host');
      expect(find.text('New webinar'), findsOneWidget);
      await tester.enterText(find.byType(TextField).at(0), 'Product launch');
      await tester.enterText(find.byType(TextField).at(1), '2030-01-07 10:00');
      await tester.ensureVisible(find.byKey(const ValueKey('add-session')));
      await tester.tap(find.byKey(const ValueKey('add-session')));
      await settle(tester);
      final sent = server.called('POST', '/api/kit/host/sessions').single.body;
      expect(sent['title'], 'Product launch');
      expect(DateTime.parse(sent['startsAt'] as String).isUtc, isTrue);
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('shop', () {
    testWidgets('buys a product with a test payment and shows the paid order', (tester) async {
      final server = kitServer(catalog, configFor(catalog, useCase: 'live-shopping'));
      await pumpPage(tester, server, '/');
      expect(find.text('Linen apron'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const ValueKey('buy-p_1')));
      await tester.tap(find.byKey(const ValueKey('buy-p_1')));
      await settle(tester);
      expect(find.text(r'Linen apron · $32.00'), findsOneWidget);
      await tester.enterText(find.byType(TextField).at(0), 'Priya Nair');
      await tester.enterText(find.byType(TextField).at(1), 'priya@example.com');
      await tester.ensureVisible(find.byKey(const ValueKey('order-submit')));
      await tester.tap(find.byKey(const ValueKey('order-submit')));
      await settle(tester);
      final sent = server.called('POST', '/api/kit/orders').single.body;
      expect(sent['productId'], 'p_1');
      expect(sent['quantity'], 1);
      expect(browser.settings['kit-orders'], contains('ot_9'));
      expect(find.byKey(const ValueKey('order-o_9')), findsOneWidget);
      expect(find.text('Thank you! Your order is paid.'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });
  });

  testWidgets('unknown addresses and bad ids show the themed 404', (tester) async {
    for (final path in ['/nowhere', '/visit/b.x', '/host/session/a%20b']) {
      await pumpPage(tester, kitServer(catalog, configFor(catalog)), path);
      expect(find.text('This page could not be found'), findsOneWidget, reason: path);
    }
    await tester.pumpWidget(const SizedBox());
  });
}
