// Overflow, the Flutter way: the overflow check of the other web kits (scripts/verify/overflow.mjs) measures the page's
// DOM, but Flutter draws on a canvas, so the layout is checked here instead. Every page of the use cases the overflow
// check covers (one of each flow, plus paid sessions, live shopping, fundraising and quality review) lays out without
// a Flutter overflow at 390, 768, 1024, 1280, 1440 and 1920 px, light and dark (any overflow fails the test). Tests draw
// text in a font wider than the real one, so this is stricter than the browser.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit_web/api/models.dart';
import 'package:meethour_starter_kit_web/kit/kit.dart';

import 'support.dart';

const useCases = ['telehealth', 'classroom', 'webinar', 'support', 'paid-sessions', 'live-shopping', 'fundraising', 'quality-review'];
const widths = [390.0, 768.0, 1024.0, 1280.0, 1440.0, 1920.0];

void main() {
  final catalog = catalogJson();
  for (final useCase in useCases) {
    for (final theme in ['clinic', 'my-brand']) {
      testWidgets('$theme × $useCase at every width, light and dark', (tester) async {
        resetBrowser();
        final config = configFor(catalog, theme: theme, useCase: useCase);
        final kit = Kit(ServerConfig.fromJson(config));
        final u = kit.useCase;
        final server = kitServer(catalog, config);
        final pages = [
          '/',
          '/book',
          '/host',
          if (kit.sells) '/host?tab=orders',
          '/host?tab=settings',
          '/visit/b_1/waiting?t=tok_1',
          if (!u.sellsBookings) '/visit/b_1?t=tok_1',
          '/host/session/s_1',
          if (u.observer) '/host/session/s_1?observe=1',
        ];
        for (final brightness in Brightness.values) {
          for (final width in widths) {
            for (final path in pages) {
              await pumpPage(tester, server, path, size: Size(width, 900), brightness: brightness);
              expect(tester.takeException(), isNull, reason: '$path at $width px, ${brightness.name}');
            }
          }
        }
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
