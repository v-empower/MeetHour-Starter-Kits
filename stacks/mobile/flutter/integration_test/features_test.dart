// End to end on a simulator or phone against running kit servers, one or more (one per use case): what runs depends
// on each server's use case (KIT_USE_CASE).
// - paid bookings (paid-sessions, marketplace): book, the payment step, pay (test payments), join → the Meet Hour SDK;
// - shop (live-shopping, fundraising): buy or give, the order paid, the host's orders;
// - silent observer (quality-review): host → Observe silently → the Meet Hour SDK, the demo notice;
// - white-label: no Meet Hour credit line;
// - every use case where guests book or queue: book (or queue), check in or get let in, join → the Meet Hour SDK.
//
//   flutter drive --driver=test_driver/integration_test.dart --target=integration_test/features_test.dart \
//     [--dart-define=KIT_RUNS=http://localhost:3260|light,http://localhost:3261|dark] [--dart-define=SHOT_PREFIX=ios]
//
// Without KIT_RUNS: the app's own kit server (kit.config.json, KIT_API_URL) once, in KIT_THEME_MODE (default: the
// phone's). --dart-define=KIT_JOIN=false checks the screens only: it stops at the Join and Observe buttons and does not
// open the Meet Hour SDK (for demo-token stand-ins, whose rooms do not exist on meethour.io). Screenshots go to build/screenshots (KIT_SHOTS_DIR changes it). While the SDK's own screen is up, the test
// prints "KIT-E2E: meeting open <name>" and waits KIT_MEETING_SECONDS: screenshots of that screen come from the device.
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
const runs = String.fromEnvironment('KIT_RUNS');
const joinMeetings = bool.fromEnvironment('KIT_JOIN', defaultValue: true);

ThemeMode modeOf(String v) => switch (v) { 'dark' => ThemeMode.dark, 'light' => ThemeMode.light, _ => ThemeMode.system };

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  var surfaceReady = false;
  var tag = prefix;

  Future<void> shot(WidgetTester tester, String name) async {
    if (Platform.isAndroid && !surfaceReady) {
      await binding.convertFlutterSurfaceToImage();
      surfaceReady = true;
    }
    await tester.pump(const Duration(milliseconds: 400));
    await binding.takeScreenshot('$tag-$name');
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
      debugPrint('KIT-E2E: meeting open $tag-$name');
      await Future<void>.delayed(const Duration(seconds: meetingSeconds));
      // On Android the SDK's own activity is in front and the app's window has no surface to copy: the picture of the
      // meeting comes from the device (adb screencap); the app is photographed after leaving.
      if (!Platform.isAndroid) await shot(tester, '$name-in-meeting');
      await tester.tap(find.text(leave).last, warnIfMissed: false);
      await tester.pump(const Duration(seconds: 2));
      debugPrint('KIT-E2E: meeting left $tag-$name');
      if (Platform.isAndroid) {
        await Future<void>.delayed(const Duration(seconds: 2));
        await shot(tester, '$name-left');
      }
    } else {
      debugPrint('KIT-E2E: meeting problem $tag-$name');
      await shot(tester, '$name-problem');
    }
  }

  /// Book tab: pick the first free time or session (none for the queue), fill in the form and submit.
  Future<void> book(WidgetTester tester, KitServices services, Kit k, String name) async {
    final u = k.useCase;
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
    } else if (k.flow == KitFlow.group || k.flow == KitFlow.webinar) {
      final open = (await services.api.sessions()).firstWhere((s) => s.seatsLeft > 0);
      await waitFor(tester, find.byKey(ValueKey('session-${open.id}')));
      await tester.tap(find.byKey(ValueKey('session-${open.id}')));
    }
    await tester.pump();
    await tester.enterText(find.widgetWithText(TextFormField, k.fill(u.copy.book['name'] ?? 'Your name')), name);
    await tester.enterText(find.widgetWithText(TextFormField, k.fill(u.copy.book['email'] ?? 'E-mail')), 'jordan@example.com');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pump(const Duration(milliseconds: 800));
    if (u.sellsBookings) await show(tester, find.byKey(const ValueKey('book-price')));
    final submit = find.widgetWithText(FilledButton, k.fill(u.copy.book['submit']));
    // On a slow device the closing keyboard can still move the button: bring it into view and tap until the
    // waiting room opens (the button is disabled while a booking is being sent, so this never books twice).
    for (var attempt = 0; attempt < 4 && find.byType(WaitingScreen).evaluate().isEmpty; attempt++) {
      await show(tester, submit);
      await tester.pump(const Duration(milliseconds: 800));
      if (attempt == 0) await shot(tester, '07-book');
      await tester.tap(submit, warnIfMissed: false);
      for (var i = 0; i < 40 && find.byType(WaitingScreen).evaluate().isEmpty; i++) {
        await tester.pump(const Duration(milliseconds: 250));
      }
    }
    try {
      await waitFor(tester, find.byType(WaitingScreen));
    } catch (_) {
      await shot(tester, '07-book-not-sent');
      rethrow;
    }
  }

  Future<void> runUseCase(WidgetTester tester, String? url, ThemeMode mode) async {
    final kit = await Kit.load(rootBundle);
    final services = KitServices(kit: kit, api: KitApi(url ?? resolveApiBase(kit.config)), store: MemoryKitStore(), meetings: MeetHourLauncher());
    await services.connect();
    expect(services.server.value, isA<ServerOnline>(), reason: 'the kit server at ${services.api.baseUrl} answers');
    final k = services.kit.value;
    final u = k.useCase;
    tag = '$prefix-${u.key}-${mode.name}';
    debugPrint('KIT-E2E: use case ${u.key} (${k.theme.key}, ${mode.name})');
    // A fresh app for each kit server (the last one's tab and pages must not carry over).
    await tester.pumpWidget(const SizedBox());
    await tester.pump();
    await tester.pumpWidget(KitApp(key: ValueKey(services.api.baseUrl), services: services, themeMode: mode));
    await waitFor(tester, find.text(k.theme.texts.text1));
    final name = 'Jordan Reyes ${DateTime.now().millisecondsSinceEpoch % 10000}';
    await shot(tester, '01-home');

    // White-label: no credit line.
    if (u.whiteLabel) {
      final page = find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down).hitTestable().first;
      await tester.scrollUntilVisible(find.text('Photo: Unsplash'), 700, scrollable: page, maxScrolls: 30);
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
      for (var i = 0; i < 50 && find.byType(BuyForm).evaluate().isNotEmpty; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
      await tester.pump(const Duration(seconds: 1));
      await waitFor(tester, find.byType(OrderRow));
      await show(tester, find.byType(OrderRow));
      await shot(tester, '06-your-orders');
      await tester.drag(find.byType(Scrollable).hitTestable().first, const Offset(0, 4000));
      await tester.pump(const Duration(milliseconds: 600));
    }

    if (k.hasBooking) {
      await book(tester, services, k, name);
      if (u.sellsBookings) {
        // Paid bookings: the payment step, pay, join.
        await waitFor(tester, find.byKey(const ValueKey('pay-button')));
        await shot(tester, '08-pay');
        await tester.tap(find.byKey(const ValueKey('pay-button')));
        await waitFor(tester, find.text(k.fill(u.copy.pay['paid'])));
        await tester.pump(const Duration(milliseconds: 500));
        await shot(tester, '09-paid');
      } else {
        await waitFor(tester, find.text(name));
        await shot(tester, '08-waiting');
      }
      final checkin = k.fill(u.copy.waiting['checkin'] ?? 'Join');
      if (!joinMeetings) {
        debugPrint('KIT-E2E: screens only, no join ${u.key}');
        await tester.pageBack();
        await tester.pump(const Duration(seconds: 1));
      } else if (u.admit) {
        // Check in (not needed in the queue), then the host lets the guest in; the waiting room opens the call.
        final button = find.widgetWithText(FilledButton, checkin);
        if (button.evaluate().isNotEmpty) await tester.tap(button);
        await tester.pump(const Duration(seconds: 1));
        await services.api.hostLogin(hostCode);
        final id = (await services.bookings.all()).last.id;
        await services.api.admit(id);
      } else {
        await show(tester, find.widgetWithText(FilledButton, checkin));
        await tester.tap(find.widgetWithText(FilledButton, checkin));
      }
      if (joinMeetings) {
        await waitFor(tester, find.byType(VisitScreen), seconds: 20);
        await meeting(tester, '10-visit', k.fill(u.copy.visit['leave'] ?? 'Leave'));
        await tester.pageBack();
        await tester.pump(const Duration(seconds: 1));
      }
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
        if (!joinMeetings) return debugPrint('KIT-E2E: done ${u.key} (screens only)');
        await show(tester, observe);
        await tester.tap(observe.first);
        await waitFor(tester, find.byType(HostSessionScreen));
        await meeting(tester, '14-observing', 'Back to dashboard');
        await tester.pump(const Duration(seconds: 1));
        await shot(tester, '15-host-after-observe');
      }
    }
    debugPrint('KIT-E2E: done ${u.key}');
  }

  testWidgets('use cases', (tester) async {
    final entries = runs.isEmpty
        ? [(null, modeOf(themeMode))]
        : [
            for (final r in runs.split(','))
              if (r.trim().isNotEmpty) (r.split('|').first.trim(), modeOf(r.contains('|') ? r.split('|').last.trim() : themeMode)),
          ];
    for (final (url, mode) in entries) {
      await runUseCase(tester, url, mode);
    }
  });
}
