// End to end for the kit API 1.1 features, on a simulator or phone against a running kit server: what runs depends on
// the server's use case (KIT_USE_CASE).
// - paid bookings (paid-sessions, marketplace): book, the payment step, pay (test payments), join → the Meet Hour SDK;
// - shop (live-shopping, fundraising): buy or give, the order paid, the host's orders;
// - silent observer (quality-review): host → Observe silently → the Meet Hour SDK, the demo notice;
// - white-label: no Meet Hour credit line.
// Plain use cases (telehealth, classroom, webinar, support): kit_flow_test.dart.
//
//   flutter drive --driver=test_driver/integration_test.dart --target=integration_test/features_test.dart \
//     --dart-define=KIT_API_URL=http://localhost:3000 [--dart-define=KIT_THEME_MODE=dark] [--dart-define=SHOT_PREFIX=ios-light]
//
// Screenshots go to build/screenshots (KIT_SHOTS_DIR changes it). While the SDK's own screen is up, the test prints
// "KIT-E2E: meeting open <name>" and waits KIT_MEETING_SECONDS: screenshots of that screen come from the simulator.
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit/api/api_base.dart';
import 'package:meethour_starter_kit/api/kit_api.dart';
import 'package:meethour_starter_kit/app.dart';
import 'package:meethour_starter_kit/app_state.dart';
import 'package:meethour_starter_kit/kit/catalog.dart';
import 'package:meethour_starter_kit/kit/fill.dart';
import 'package:meethour_starter_kit/kit/kit.dart';
import 'package:meethour_starter_kit/meeting/meeting_launcher.dart';
import 'package:meethour_starter_kit/screens/host_session_screen.dart';
import 'package:meethour_starter_kit/screens/shop.dart';
import 'package:meethour_starter_kit/screens/visit_screen.dart';
import 'package:meethour_starter_kit/screens/waiting_screen.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';
import 'package:meethour_starter_kit/widgets/problem_panel.dart';

const prefix = String.fromEnvironment('SHOT_PREFIX', defaultValue: 'kit');
const hostCode = String.fromEnvironment('KIT_HOST_CODE', defaultValue: 'demo');
const meetingSeconds = int.fromEnvironment('KIT_MEETING_SECONDS', defaultValue: 20);
const themeMode = String.fromEnvironment('KIT_THEME_MODE', defaultValue: 'system');

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  var surfaceReady = false;

  Future<void> shot(WidgetTester tester, String name) async {
    if (Platform.isAndroid && !surfaceReady) {
      await binding.convertFlutterSurfaceToImage();
      surfaceReady = true;
    }
    await tester.pump(const Duration(milliseconds: 400));
    await binding.takeScreenshot('$prefix-$name');
  }

  Future<void> waitFor(WidgetTester tester, Finder finder, {int seconds = 25}) async {
    final end = DateTime.now().add(Duration(seconds: seconds));
    while (DateTime.now().isBefore(end)) {
      await tester.pump(const Duration(milliseconds: 100));
      if (finder.evaluate().isNotEmpty) return;
      await Future<void>.delayed(const Duration(milliseconds: 200));
    }
    throw TestFailure('Timed out waiting for $finder');
  }

  Future<void> show(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder.first);
    await tester.pump(const Duration(milliseconds: 500));
  }

  /// The meeting opened by the SDK (or the panel saying why it could not), then leave.
  Future<void> meeting(WidgetTester tester, String name, String leave) async {
    await waitFor(tester, find.byWidgetPredicate((w) => w is InMeetingCard || w is ProblemPanel), seconds: 40);
    if (find.byType(InMeetingCard).evaluate().isNotEmpty) {
      debugPrint('KIT-E2E: meeting open $name');
      await Future<void>.delayed(const Duration(seconds: meetingSeconds));
      await shot(tester, '$name-in-meeting');
      await tester.tap(find.text(leave).last);
      await tester.pump(const Duration(seconds: 2));
      debugPrint('KIT-E2E: meeting left $name');
    } else {
      debugPrint('KIT-E2E: meeting problem $name');
      await shot(tester, '$name-problem');
    }
  }

  testWidgets('use case features', (tester) async {
    final kit = await Kit.load(rootBundle);
    final services = KitServices(kit: kit, api: KitApi(resolveApiBase(kit.config)), store: MemoryKitStore(), meetings: MeetHourLauncher());
    await services.connect();
    expect(services.server.value, isA<ServerOnline>(), reason: 'the kit server at ${services.api.baseUrl} answers');
    final k = services.kit.value;
    final u = k.useCase;
    debugPrint('KIT-E2E: use case ${u.key} (${k.theme.key})');
    final mode = switch (themeMode) { 'dark' => ThemeMode.dark, 'light' => ThemeMode.light, _ => ThemeMode.system };
    await tester.pumpWidget(KitApp(services: services, themeMode: mode));
    await waitFor(tester, find.text(k.theme.texts.text1));
    final name = 'Jordan Reyes ${DateTime.now().millisecondsSinceEpoch % 10000}';
    await shot(tester, '01-home');

    // White-label: no credit line.
    if (u.whiteLabel) {
      await waitFor(tester, find.text('Photo: Unsplash'));
      await show(tester, find.text('Photo: Unsplash'));
      expect(find.textContaining('Meet Hour'), findsNothing);
      await shot(tester, '02-home-footer');
    }

    // Shop: buy (or give) the first product with test payments.
    if (u.sellsProducts) {
      await waitFor(tester, find.byType(ShopSection));
      await show(tester, find.byType(ShopSection));
      await waitFor(tester, find.byType(ProductRow));
      await shot(tester, '03-shop');
      final product = (await services.api.products()).first;
      final row = find.byKey(ValueKey('product-${product.id}'));
      await show(tester, row);
      await tester.tap(find.descendant(of: row, matching: find.byType(FilledButton)));
      await waitFor(tester, find.byType(BuyForm));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.enterText(find.descendant(of: find.byType(BuyForm), matching: find.byType(TextFormField)).first, name);
      await tester.enterText(find.descendant(of: find.byType(BuyForm), matching: find.byType(TextFormField)).last, 'jordan@example.com');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pump(const Duration(milliseconds: 800));
      await tester.tap(find.byTooltip('More'));
      await tester.pump(const Duration(milliseconds: 300));
      await shot(tester, '04-buy');
      await tester.tap(find.byKey(const ValueKey('order-submit')));
      await waitFor(tester, find.text(k.fill(u.copy.shop['ordered'])));
      await shot(tester, '05-ordered');
      await tester.tap(find.text('Done'));
      await tester.pump(const Duration(seconds: 1));
      await waitFor(tester, find.byType(OrderRow));
      await show(tester, find.byType(OrderRow));
      await shot(tester, '06-your-orders');
      await tester.drag(find.byType(Scrollable).hitTestable().first, const Offset(0, 4000));
      await tester.pump(const Duration(milliseconds: 600));
    }

    // Paid bookings: book, the payment step, pay, join.
    if (u.sellsBookings) {
      await tester.tap(find.byType(NavigationDestination).at(1));
      await tester.pump(const Duration(milliseconds: 600));
      if (k.flow == KitFlow.oneToOne) {
        String? slotKey;
        for (final day in nextWeekdays(7)) {
          final free = (await services.api.slots(ymd(day))).slots.where((s) => s.available).toList();
          if (free.isEmpty) continue;
          await tester.tap(find.byKey(ValueKey('day-${ymd(day)}')));
          slotKey = 'slot-${free.first.startsAtRaw}';
          await waitFor(tester, find.byKey(ValueKey(slotKey)));
          break;
        }
        expect(slotKey, isNotNull, reason: 'a free time this week');
        await show(tester, find.byKey(ValueKey(slotKey!)));
        await tester.tap(find.byKey(ValueKey(slotKey)));
      } else {
        final open = (await services.api.sessions()).firstWhere((s) => s.seatsLeft > 0);
        await waitFor(tester, find.byKey(ValueKey('session-${open.id}')));
        await tester.tap(find.byKey(ValueKey('session-${open.id}')));
      }
      await tester.pump();
      await tester.enterText(find.widgetWithText(TextFormField, k.fill(u.copy.book['name'] ?? 'Your name')), name);
      await tester.enterText(find.widgetWithText(TextFormField, k.fill(u.copy.book['email'] ?? 'E-mail')), 'jordan@example.com');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pump(const Duration(milliseconds: 800));
      await show(tester, find.byKey(const ValueKey('book-price')));
      await shot(tester, '07-book-price');
      final submit = find.widgetWithText(FilledButton, k.fill(u.copy.book['submit']));
      await show(tester, submit);
      await tester.tap(submit);
      await waitFor(tester, find.byType(WaitingScreen));
      await waitFor(tester, find.byKey(const ValueKey('pay-button')));
      await shot(tester, '08-pay');
      await tester.tap(find.byKey(const ValueKey('pay-button')));
      await waitFor(tester, find.text(k.fill(u.copy.pay['paid'])));
      await tester.pump(const Duration(milliseconds: 500));
      await shot(tester, '09-paid');
      final joinLabel = k.fill(u.admit ? u.copy.waiting['checkin'] : (u.copy.waiting['checkin'] ?? 'Join'));
      await show(tester, find.widgetWithText(FilledButton, joinLabel));
      await tester.tap(find.widgetWithText(FilledButton, joinLabel));
      await waitFor(tester, find.byType(VisitScreen), seconds: 15);
      await meeting(tester, '10-paid-visit', k.fill(u.copy.visit['leave'] ?? 'Leave'));
      await tester.pageBack();
      await tester.pump(const Duration(seconds: 1));
    }

    // Host: sign in, plan badge, orders, Observe silently.
    if (u.observer || u.sellsProducts || u.plan == 'webinar') {
      await tester.tap(find.byType(NavigationDestination).last);
      await waitFor(tester, find.text('Sign in'));
      await tester.enterText(find.byType(TextField).hitTestable().first, hostCode);
      await tester.tap(find.text('Sign in'));
      await waitFor(tester, find.text(k.fill(u.copy.host['upcoming'])).hitTestable());
      await tester.pump(const Duration(seconds: 1));
      await shot(tester, '11-host');
      if (u.plan == 'webinar') expect(find.byKey(const ValueKey('plan-badge')), findsOneWidget);
      if (u.sellsProducts) {
        await tester.tap(find.widgetWithText(Tab, k.fill(u.copy.shop['orders'])));
        await waitFor(tester, find.byType(OrderRow).hitTestable());
        await shot(tester, '12-host-orders');
        await tester.tap(find.byType(Tab).first);
        await tester.pump(const Duration(seconds: 1));
      }
      if (u.observer) {
        final observe = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('observe-'));
        await waitFor(tester, observe);
        await show(tester, find.text(k.fill(u.copy.observer['visible'])));
        await shot(tester, '13-host-observe');
        await show(tester, observe);
        await tester.tap(observe.first);
        await waitFor(tester, find.byType(HostSessionScreen));
        await meeting(tester, '14-observing', 'Back to dashboard');
        await tester.pump(const Duration(seconds: 1));
        await shot(tester, '15-host-after-observe');
      }
    }
  });
}
