// Every theme (the 22 dashboard themes and My brand) × every use case (414 cells), light and dark, 390 and 1280 px wide:
// every page renders with the use case's texts and without layout errors (a Flutter overflow fails the test): home
// (hero, shop where it sells), booking, the waiting room (with the payment step for paid bookings), the guest's meeting,
// the host dashboard (orders tab, plan badge, Observe silently where the use case has them), the host's meeting, the
// silent observer and the 404. The kit server is a fake shaped by the use case (test/support.dart).
//
// test/matrix/part_<n>_test.dart each run a sixth of the use cases × all themes, so `flutter test` runs them side by side.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit_web/api/models.dart';
import 'package:meethour_starter_kit_web/kit/kit.dart';

import '../support.dart';

const parts = 6;
const widths = [390.0, 1280.0];

void runMatrix(int part) {
  final catalog = catalogJson();
  final keys = (catalog['useCases'] as Map).keys.cast<String>().toList();
  if (part == 0) {
    test('the catalog has the 22 themes and 18 use cases', () {
      expect(catalog['themes'] as List, hasLength(22));
      expect(keys, hasLength(18));
    });
  }
  for (final useCase in [for (var i = part; i < keys.length; i += parts) keys[i]]) {
    group(useCase, () {
      for (final theme in themeKeys(catalog)) {
        testWidgets('$theme × $useCase', (tester) async {
          resetBrowser();
          final config = configFor(catalog, theme: theme, useCase: useCase);
          final kit = Kit(ServerConfig.fromJson(config));
          final u = kit.useCase;
          expect(kit.theme.key, theme);
          final server = kitServer(catalog, config);
          for (final brightness in Brightness.values) {
            for (final width in widths) {
              final size = Size(width, 900);
              Future<void> page(String path) => pumpPage(tester, server, path, size: size, brightness: brightness);

              await page('/');
              expect(find.text(kit.theme.texts.text1), findsOneWidget);
              expect(find.text('${kit.fill(u.copy.cta)} →'), findsOneWidget);
              expect(find.text(kit.theme.texts.featuresTitle), findsOneWidget);
              expect(Theme.of(tester.element(find.text(kit.theme.texts.text1))).brightness, brightness);
              if (kit.sells) expect(find.text(kit.fill(u.copy.shop['title'])), findsWidgets);

              if (kit.hasBooking) {
                await page('/book');
                expect(find.text(kit.bookTitle), findsWidgets);
                expect(find.byKey(const ValueKey('book-submit')), findsOneWidget);
              }

              await page('/visit/b_1/waiting?t=tok_1');
              expect(find.text('Jordan Reyes'), findsOneWidget);
              expect(find.byKey(const ValueKey('pay-button')), u.sellsBookings ? findsOneWidget : findsNothing);

              if (!u.sellsBookings) {
                await page('/visit/b_1?t=tok_1');
                expect(find.byKey(const ValueKey('meeting')), findsOneWidget);
                if (kit.sells) expect(find.byWidgetPredicate((w) => '${w.key}'.contains('product-')), findsWidgets);
              }

              await page('/host');
              expect(find.text(kit.fill(u.copy.host['title'])), findsOneWidget);
              expect(find.byKey(const ValueKey('plan-badge')), u.plan == 'webinar' ? findsOneWidget : findsNothing);
              expect(find.byKey(const ValueKey('observe-s_1')), u.observer ? findsOneWidget : findsNothing);
              expect(find.byKey(const ValueKey('tab-orders')), kit.sells ? findsOneWidget : findsNothing);
              if (kit.sells) {
                await page('/host?tab=orders');
                expect(find.byKey(const ValueKey('host-order-o_1')), findsOneWidget);
              }

              await page('/host/session/s_1');
              expect(find.byKey(const ValueKey('meeting')), findsOneWidget);
              if (u.observer) {
                await page('/host/session/s_1?observe=1');
                expect(find.text(kit.fill(u.copy.observer['visible'])), findsOneWidget);
              }

              await page('/nowhere');
              expect(find.text('This page could not be found'), findsOneWidget);
            }
          }
          await tester.pumpWidget(const SizedBox());
        });
      }
    });
  }
}
