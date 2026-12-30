// End to end on a simulator or phone, against a running kit server: home, booking, the waiting room, the host signs in
// and admits the guest, Meeting settings and webhooks, then the guest joins (the Meet Hour SDK opens the meeting, or
// the app explains that demo meetings are unavailable).
//
//   flutter drive --driver=test_driver/integration_test.dart --target=integration_test/kit_flow_test.dart \
//     --dart-define=KIT_API_URL=http://localhost:3000 [--dart-define=KIT_HOST_CODE=demo] [--dart-define=SHOT_PREFIX=ios-light] \
//     [--dart-define=KIT_THEME_MODE=dark]
//
// Screenshots go to build/screenshots (KIT_SHOTS_DIR changes it).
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
import 'package:meethour_starter_kit/screens/visit_screen.dart';
import 'package:meethour_starter_kit/screens/waiting_screen.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';
import 'package:meethour_starter_kit/widgets/common.dart';
import 'package:meethour_starter_kit/widgets/problem_panel.dart';

const prefix = String.fromEnvironment('SHOT_PREFIX', defaultValue: 'kit');
const hostCode = String.fromEnvironment('KIT_HOST_CODE', defaultValue: 'demo');
const meetingSeconds = int.fromEnvironment('KIT_MEETING_SECONDS', defaultValue: 20);
const themeMode = String.fromEnvironment('KIT_THEME_MODE', defaultValue: 'system');

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  var surfaceReady = false;

  Future<void> shot(WidgetTester tester, String name) async {
    // Android takes screenshots of the Flutter view only after it is turned into an image.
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

  Finder vertical() => find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down).hitTestable().first;

  Future<void> scrollDown(WidgetTester tester, {double by = 650}) async {
    final list = vertical();
    await tester.drag(list, Offset(0, -by));
    await tester.pump(const Duration(milliseconds: 600));
  }

  testWidgets('book, wait, get admitted by the host, join', (tester) async {
    final kit = await Kit.load(rootBundle);
    final services = KitServices(kit: kit, api: KitApi(resolveApiBase(kit.config)), store: MemoryKitStore(), meetings: MeetHourLauncher());
    await services.connect(); // as main() does: the server's theme, use case and app name
    expect(services.server.value, isA<ServerOnline>(), reason: 'the kit server at ${services.api.baseUrl} answers');
    final k = services.kit.value;
    final mode = switch (themeMode) { 'dark' => ThemeMode.dark, 'light' => ThemeMode.light, _ => ThemeMode.system };
    await tester.pumpWidget(KitApp(services: services, themeMode: mode));
    await waitFor(tester, find.text(k.theme.texts.text1));
    await waitFor(tester, find.textContaining('Demo mode').hitTestable(), seconds: 10).catchError((_) {});
    final name = 'Jordan Reyes ${DateTime.now().millisecondsSinceEpoch % 10000}';

    // Home
    await shot(tester, '01-home');
    await scrollDown(tester, by: 700);
    await shot(tester, '02-home-features');
    await scrollDown(tester, by: 900);
    await shot(tester, '03-home-how');
    await scrollDown(tester, by: 1200);
    await shot(tester, '04-home-band');

    // Book
    await tester.tap(find.byType(NavigationDestination).at(1));
    await tester.pump(const Duration(milliseconds: 500));
    String? sessionKey;
    if (k.flow == KitFlow.oneToOne) {
      await waitFor(tester, find.text(k.fill(k.copy.book['slots'])));
      // The first free time this week, from the kit API, then tap its day and time.
      for (final day in nextWeekdays(7)) {
        final slots = await services.api.slots(ymd(day));
        final free = slots.slots.where((s) => s.available).toList();
        if (free.isEmpty) continue;
        await tester.tap(find.byKey(ValueKey('day-${ymd(day)}')));
        await waitFor(tester, find.byKey(ValueKey('slot-${free.first.startsAtRaw}')));
        sessionKey = 'slot-${free.first.startsAtRaw}';
        break;
      }
      expect(sessionKey, isNotNull, reason: 'a free time this week');
      await shot(tester, '05-book');
      await tester.ensureVisible(find.byKey(ValueKey(sessionKey!)));
      await tester.pump();
      await tester.tap(find.byKey(ValueKey(sessionKey)));
    } else if (k.flow == KitFlow.group || k.flow == KitFlow.webinar) {
      final sessions = await services.api.sessions();
      final open = sessions.firstWhere((s) => s.seatsLeft > 0);
      await waitFor(tester, find.byKey(ValueKey('session-${open.id}')));
      await shot(tester, '05-book');
      await tester.tap(find.byKey(ValueKey('session-${open.id}')));
    } else {
      await shot(tester, '05-book');
    }
    await tester.pump();
    await tester.enterText(find.widgetWithText(TextFormField, k.fill(k.copy.book['name'] ?? 'Your name')), name);
    await tester.enterText(find.widgetWithText(TextFormField, k.fill(k.copy.book['email'] ?? 'E-mail')), 'jordan@example.com');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    FocusManager.instance.primaryFocus?.unfocus(); // the keyboard can cover the button
    await tester.pump(const Duration(milliseconds: 800));
    // The button (the page title and the tab can say the same).
    final submit = find.widgetWithText(FilledButton, k.fill(k.copy.book['submit']));
    await tester.ensureVisible(submit);
    await tester.pump(const Duration(milliseconds: 300));
    await shot(tester, '06-book-filled');
    await tester.tap(submit);

    // Waiting room
    await waitFor(tester, find.byType(WaitingScreen));
    await waitFor(tester, find.text(name));
    await shot(tester, '07-waiting-booked');
    if (k.useCase.admit) {
      final checkin = find.text(k.fill(k.copy.waiting['checkin']));
      if (checkin.evaluate().isNotEmpty) {
        await tester.tap(checkin);
        await waitFor(tester, find.text(k.fill(k.copy.waiting['text'])));
      }
      await shot(tester, '08-waiting');
    }
    await tester.pageBack();
    await tester.pump(const Duration(milliseconds: 600));

    // Host: sign in, see the guest, admit
    await tester.tap(find.byType(NavigationDestination).last);
    await waitFor(tester, find.text('Sign in'));
    await shot(tester, '09-host-login');
    await tester.enterText(find.byType(TextField).hitTestable().first, hostCode);
    await tester.tap(find.text('Sign in'));
    await waitFor(tester, find.text(k.fill(k.copy.host['upcoming'])).hitTestable());
    await waitFor(tester, find.textContaining(name).hitTestable());
    await shot(tester, '10-host-today');
    if (k.useCase.admit) {
      final row = find.ancestor(of: find.text(name).first, matching: find.byType(KitRow));
      await tester.tap(find.descendant(of: row, matching: find.text(k.fill(k.copy.host['admit']))));
      await tester.pump(const Duration(seconds: 2));
      await shot(tester, '11-host-admitted');
    }

    await tester.tap(find.text('Meeting settings'));
    await waitFor(tester, find.text('Toolbar buttons').hitTestable());
    await shot(tester, '12-host-settings');
    await scrollDown(tester, by: 1100);
    await shot(tester, '13-host-settings-config');
    await scrollDown(tester, by: 1100);
    await shot(tester, '14-host-settings-preview');

    await tester.tap(find.text('Webhooks'));
    await waitFor(tester, find.text('Send a test webhook').hitTestable());
    await tester.tap(find.text('Send a test webhook'));
    await waitFor(tester, find.textContaining('Test webhook received').hitTestable(), seconds: 15).catchError((_) {});
    await shot(tester, '15-host-webhooks');

    // The guest joins: back to the booking from Home
    await tester.tap(find.byType(NavigationDestination).first);
    await tester.pump(const Duration(milliseconds: 500));
    final saved = find.text(name).hitTestable();
    for (var i = 0; i < 6 && saved.evaluate().isEmpty; i++) {
      await tester.drag(vertical(), const Offset(0, 1500));
      await tester.pump(const Duration(milliseconds: 500));
    }
    await waitFor(tester, find.textContaining(name));
    await shot(tester, '16-home-your-bookings');
    await tester.tap(find.textContaining(name).first);
    if (!k.useCase.admit) {
      await waitFor(tester, find.text(k.fill(k.copy.waiting['checkin'])));
      await tester.tap(find.text(k.fill(k.copy.waiting['checkin'])));
    }
    await waitFor(tester, find.byType(VisitScreen), seconds: 15);
    await waitFor(tester, find.byWidgetPredicate((w) => w is InMeetingCard || w is ProblemPanel), seconds: 40);
    if (find.byType(InMeetingCard).evaluate().isNotEmpty) {
      // The Meet Hour SDK's meeting screen is up over the app (screenshots of it come from the simulator itself).
      debugPrint('KIT-E2E: meeting open 17-visit');
      await Future<void>.delayed(const Duration(seconds: meetingSeconds));
      await shot(tester, '17-visit-in-meeting');
      await tester.tap(find.text(k.fill(k.copy.visit['leave'] ?? 'Leave')));
      await waitFor(tester, find.text(k.fill(k.copy.visit['ended'])), seconds: 20);
      await shot(tester, '18-visit-ended');
    } else {
      debugPrint('KIT-E2E: ${find.byType(DemoUnavailablePanel).evaluate().isNotEmpty ? 'demo unavailable' : 'problem'}');
      await shot(tester, '17-visit-problem');
    }
  });
}
