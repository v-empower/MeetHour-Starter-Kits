// Every theme (the 22 dashboard themes and My brand) × every use case, from kit/catalog.json (or, in the starter kits
// repository, catalog/kit-catalog.json):
// the main screens render in light and dark without errors or overflow on a 360-point-wide phone, with the use case's
// texts: Home (hero, shop where it sells, footer), Book, the waiting room (with the payment step for paid bookings),
// the call screen, the host dashboard (orders, Observe silently, plan badge where the use case has them), the buy sheet
// and the observer's screen. The server answers come from a fake kit server shaped by the use case.
//
// test/matrix/part_<n>_test.dart each run a sixth of the use cases (× all themes), so `flutter test` runs them side by
// side.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit/app.dart';
import 'package:meethour_starter_kit/app_state.dart';
import 'package:meethour_starter_kit/kit/catalog.dart';
import 'package:meethour_starter_kit/kit/fill.dart';
import 'package:meethour_starter_kit/kit/kit.dart';
import 'package:meethour_starter_kit/screens/book_screen.dart';
import 'package:meethour_starter_kit/screens/host_screen.dart';
import 'package:meethour_starter_kit/screens/host_session_screen.dart';
import 'package:meethour_starter_kit/screens/shop.dart';
import 'package:meethour_starter_kit/screens/visit_screen.dart';
import 'package:meethour_starter_kit/screens/waiting_screen.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';
import 'package:meethour_starter_kit/theme.dart';

import '../support.dart';

/// A phone 360 points wide, tall enough that every section of a page is built and laid out.
const _size = Size(360, 8000);

/// How many `part_<n>_test.dart` files share the use cases.
const parts = 6;

/// A "My brand" kit as the Meet Hour Studio download writes it (KIT_THEME=my-brand with KIT_BRAND_*).
const sampleBrand = {
  'name': 'Acme Care',
  'colors': {'primary': '#b91c1c', 'accent': '#f59e0b'},
  'logo': '',
};

String _iso(DateTime t) => t.toUtc().toIso8601String();

/// The kit server for one use case: sample sessions and slots, a booking (unpaid when the use case sells bookings),
/// its products and orders, the host's overview, and the joins.
FakeServer serverFor(Kit kit, Map<String, dynamic> useCaseJson) {
  final u = kit.useCase;
  final start = DateTime.now().add(const Duration(minutes: 30));
  Map<String, dynamic> session(String id, {int seatsLeft = 5}) => {
        'id': id,
        'title': '${u.shortName} ${kit.vars['noun']}',
        'kind': u.flow.value,
        'startsAt': _iso(start),
        'durationMin': u.session.durationMin,
        'capacity': u.session.capacity,
        'seatsLeft': seatsLeft,
        'status': 'scheduled',
        'hasMeeting': true,
      };
  final p = u.payment;
  Map<String, dynamic> booking(String id, String name, {String? paymentStatus}) => {
        'id': id,
        'sessionId': 's_1',
        'name': name,
        'email': '${name.split(' ').first.toLowerCase()}@example.com',
        'notes': '',
        'status': u.admit ? 'waiting' : 'booked',
        'paymentStatus': paymentStatus ?? (u.sellsBookings ? 'unpaid' : 'none'),
        'amount': p?.price ?? 0,
        'currency': p?.currency ?? 'USD',
      };
  final products = [
    for (final raw in (useCaseJson['products'] as List? ?? const []))
      if (raw is Map) {...raw.cast<String, dynamic>(), 'imageUrl': raw['image'] ?? ''},
  ];
  Map<String, dynamic> order(String id, String status) {
    final product = products.isEmpty ? {'id': 'p_1', 'name': 'Item', 'price': 1000, 'currency': 'USD'} : products.first;
    return {
      'id': id,
      'productId': product['id'],
      'productName': product['name'],
      'quantity': 2,
      'amount': (product['price'] as num).toInt() * 2,
      'currency': product['currency'] ?? 'USD',
      'buyerName': 'Priya Nair',
      'buyerEmail': 'priya@example.com',
      'status': status,
      'createdAt': _iso(DateTime.now()),
      'paidAt': null,
    };
  }

  Map<String, dynamic> join(String role) => {
        'join': {
          'domain': 'meethour.io',
          'meetingId': 'MHR1',
          'jwt': '',
          'passcode': 'p',
          'displayName': role == 'observer' ? 'Quality reviewer (observer)' : 'Jordan Reyes',
          'role': role,
          'demo': true,
          if (role == 'observer') 'observerVisible': true,
          'expiresAt': _iso(DateTime.now().add(const Duration(minutes: 10))),
          'conference': {
            'toolbar': ['microphone', 'camera', 'hangup'],
            'config': {'prejoinPageEnabled': true},
            'featureFlags': {'invite.enabled': false, 'tile-view.enabled': true},
          },
        },
      };

  final day = DateTime.now();
  return FakeServer({
    'GET /api/kit/config': (_) => configAnswer(
          payments: p == null ? null : {'provider': 'test', 'mode': p.mode, 'price': p.booking ? p.price : null, 'currency': p.currency, 'label': p.label},
        ),
    'GET /api/kit/slots': (c) => {
          'date': c.request.url.queryParameters['date'],
          'timezone': 'UTC',
          'slots': [
            for (var i = 0; i < 6; i++) {'startsAt': _iso(DateTime(day.year, day.month, day.day, 9 + i)), 'available': i != 1},
          ],
        },
    'GET /api/kit/sessions': (_) => {'sessions': [session('s_1'), session('s_2', seatsLeft: 0)]},
    'GET /api/kit/bookings/b_1': (_) => {'booking': booking('b_1', 'Jordan Reyes'), 'session': session('s_1')},
    'POST /api/kit/bookings/b_1/join': (_) => join('guest'),
    'GET /api/kit/products': (_) => {'products': products},
    'GET /api/kit/orders/o_1': (_) => {'order': order('o_1', 'paid')},
    'GET /api/kit/host/overview': (_) => {
          'waiting': u.admit ? [{'booking': booking('b_1', 'Jordan Reyes'), 'session': session('s_1')}] : <Object>[],
          'upcoming': [
            {
              'session': session('s_1'),
              'bookings': [booking('b_1', 'Jordan Reyes', paymentStatus: u.sellsBookings ? 'paid' : 'none'), booking('b_2', 'Sam Okafor')],
            },
          ],
          'events': <Object>[],
          'orders': u.sellsProducts ? [order('o_1', 'paid'), order('o_2', 'unpaid')] : <Object>[],
          'mode': 'demo',
        },
    'POST /api/kit/host/sessions/s_1/join': (_) => join('host'),
    'POST /api/kit/host/sessions/s_1/observe': (_) => join('observer'),
  });
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 4; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

Future<void> _screen(WidgetTester tester, KitServices services, Widget screen, Brightness brightness) async {
  final tokens = tokensFor(services.kit.value.theme.colors);
  await tester.pumpWidget(KitScope(
    services: services,
    kit: services.kit.value,
    server: services.server.value,
    child: MaterialApp(
      theme: buildTheme(brightness == Brightness.light ? tokens.light : tokens.dark, brightness),
      home: Scaffold(body: screen),
    ),
  ));
  await _settle(tester);
}

/// Every theme × the use cases at positions part, part + [parts], part + 2 × [parts] ... of the catalog.
void runMatrix(int part) {
  final json = realCatalogJson();
  if (json == null) {
    test('every theme × every use case', () => markTestSkipped('No catalog: run node scripts/create-kit.mjs --in-place'));
    return;
  }
  final catalog = Catalog.fromJson(json);
  final useCasesJson = (json['useCases'] as Map).cast<String, dynamic>();
  final keys = catalog.useCases.keys.toList();

  if (part == 0) {
    test('the catalog has the 22 themes and 18 use cases', () {
      expect(catalog.themes, hasLength(22));
      expect(catalog.useCases, hasLength(18));
    });
  }
  final themeKeys = [for (final t in catalog.themes) t.key, 'my-brand'];

  for (final useCase in [for (var i = part; i < keys.length; i += parts) keys[i]]) {
    group(useCase, () {
      for (final theme in themeKeys) {
        testWidgets('$theme × $useCase, light and dark', (tester) async {
          tester.view.physicalSize = _size * 3;
          tester.view.devicePixelRatio = 3;
          addTearDown(tester.view.reset);

          final kit = Kit.resolve(catalog, KitConfig(theme: theme, useCase: useCase, brand: theme == 'my-brand' ? sampleBrand : null));
          final u = kit.useCase;
          expect(kit.theme.key, theme);
          if (theme == 'my-brand') expect(kit.appName, 'Acme Care');
          expect(u.key, useCase);
          final server = serverFor(kit, (useCasesJson[useCase] as Map).cast<String, dynamic>());
          final launcher = FakeLauncher();
          final store = MemoryKitStore({'kit-host-code': 'demo'});
          await SavedBookings(store).save(SavedBooking(
              id: 'b_1', token: 'tok_1', title: '${u.shortName} ${kit.vars['noun']}', startsAt: DateTime.now().add(const Duration(minutes: 30)), name: 'Jordan Reyes', email: 'jordan@example.com'));
          if (u.sellsProducts) await SavedOrders(store).save(SavedOrder(id: 'o_1', token: 'ot_1', createdAt: DateTime.now()));
          final services = fakeServices(kit, server, launcher: launcher, store: store);

          for (final brightness in Brightness.values) {
            final mode = brightness == Brightness.light ? ThemeMode.light : ThemeMode.dark;

            // Home, in the whole app (with the Book and host tabs behind it).
            services.server.value = const ServerChecking();
            await tester.pumpWidget(KitApp(services: services, themeMode: mode));
            await _settle(tester);
            expect(services.server.value, isA<ServerOnline>());
            expect(find.text(kit.theme.texts.text1), findsOneWidget);
            expect(find.text('${kit.fill(u.copy.cta)} →'), findsOneWidget);
            expect(find.text(u.whiteLabel ? 'Photo: Unsplash' : 'Video meetings by Meet Hour · Photo: Unsplash'), findsOneWidget);
            if (u.sellsProducts) {
              expect(find.byType(ProductRow), findsWidgets);
              expect(find.text(kit.fill(u.copy.shop['title'])), findsWidgets);
              expect(find.byType(OrderRow), findsOneWidget);
            } else {
              expect(find.byType(ShopSection), findsNothing);
            }

            // Book.
            if (kit.hasBooking) {
              await _screen(tester, services, const BookScreen(), brightness);
              expect(find.text(kit.bookTitle), findsWidgets);
              expect(find.widgetWithText(FilledButton, kit.fill(u.copy.book['submit'] ?? 'Book')), findsOneWidget);
              if (u.sellsBookings) expect(find.byKey(const ValueKey('book-price')), findsOneWidget);
            }

            // The waiting room, with the payment step for paid bookings.
            await _screen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(minutes: 5)), brightness);
            expect(find.text('Jordan Reyes'), findsOneWidget);
            expect(find.text(kit.fill(u.copy.demo['booked'])), findsOneWidget); // demo mode: the room is made at the first join
            if (u.sellsBookings) {
              expect(find.text(kit.fill(u.copy.pay['button'], {'amount': formatMoney(u.payment!.price, u.payment!.currency)})), findsOneWidget);
              expect(find.text(kit.fill(u.copy.pay['test'])), findsOneWidget);
            } else {
              expect(find.byKey(const ValueKey('pay-button')), findsNothing);
            }

            // The call screen (the SDK's meeting opens over it), with the shop where the use case sells.
            await _screen(tester, services, const VisitScreen(bookingId: 'b_1', token: 'tok_1'), brightness);
            expect(find.byType(InMeetingCard), findsOneWidget);
            expect(launcher.opened.last.meetingId, 'MHR1');
            expect(find.byType(ShopSection), u.sellsProducts ? findsOneWidget : findsNothing);

            // The host dashboard.
            await _screen(tester, services, const HostScreen(), brightness);
            expect(find.text(kit.fill(u.copy.host['title'])), findsOneWidget);
            expect(find.text('${u.shortName} ${kit.vars['noun']}'), findsWidgets);
            expect(find.byKey(const ValueKey('plan-badge')), u.plan == 'webinar' ? findsOneWidget : findsNothing);
            expect(find.byKey(const ValueKey('observe-s_1')), u.observer ? findsOneWidget : findsNothing);
            expect(find.widgetWithText(Tab, kit.fill(u.copy.shop['orders'])), u.sellsProducts ? findsOneWidget : findsNothing);
            if (u.sellsProducts) {
              await tester.tap(find.widgetWithText(Tab, kit.fill(u.copy.shop['orders'])));
              await tester.pump();
              await tester.pump(const Duration(milliseconds: 400));
              expect(find.byType(OrderRow), findsNWidgets(2));
            }

            // The buy (or give) sheet.
            if (u.sellsProducts) {
              final first = (await services.api.products()).first;
              await _screen(tester, services, BuyForm(product: first, name: 'Jordan Reyes', email: 'jordan@example.com'), brightness);
              expect(find.text('${kit.fill(u.copy.shop['buy'])} · ${formatMoney(first.price, first.currency)}'), findsOneWidget);
              expect(find.text(kit.fill(u.copy.shop['quantity'])), findsOneWidget);
            }

            // The observer's screen.
            if (u.observer) {
              await _screen(tester, services, const HostSessionScreen(sessionId: 's_1', title: 'Review', observe: true), brightness);
              expect(launcher.opened.last.isObserver, isTrue);
              expect(find.text(kit.fill(u.copy.observer['visible'])), findsOneWidget);
            }
          }
          await tester.pumpWidget(const SizedBox());
        });
      }
    });
  }
}
