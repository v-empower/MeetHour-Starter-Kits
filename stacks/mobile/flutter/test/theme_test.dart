import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit/kit/catalog.dart';
import 'package:meethour_starter_kit/theme.dart';

import 'support.dart';

void main() {
  group('the same colours as the web kit (lib/theme.ts)', () {
    // test/fixtures/web_tokens.json was produced by running the web kit's own tokens() on these palettes.
    final web = readJson('test/fixtures/web_tokens.json');
    for (final key in web.keys.where((k) => !k.startsWith('_'))) {
      test(key, () {
        final entry = web[key] as Map<String, dynamic>;
        final t = tokensFor(ThemeColors.fromJson(entry['colors'] as Map<String, dynamic>));
        expect(t.light.toCssVars(), Map<String, String>.from(entry['light'] as Map));
        expect(t.dark.toCssVars(), Map<String, String>.from(entry['dark'] as Map));
      });
    }

    test('helpers', () {
      final h = web['_helpers'] as Map<String, dynamic>;
      expect(readableOn('#ffff00', '#ffffff', 4.5), h['readableOn_yellow']);
      expect(contrast('#000000', '#ffffff'), closeTo((h['contrast_black_white'] as num).toDouble(), 1e-9));
      expect(mix('#000000', '#ffffff', 0.5), h['mix_half']);
      expect(hexToRgb('#abc'), (0xaa, 0xbb, 0xcc));
      expect(hexToRgb('not a colour'), (0, 0, 0));
    });
  });

  group('readable in light and dark for every theme', () {
    final json = realCatalogJson();
    final themes = json == null ? <KitTheme>[] : Catalog.fromJson(json).themes;

    test('the catalog has the 22 dashboard themes', () {
      if (json == null) return markTestSkipped('No catalog: run node scripts/create-kit.mjs --in-place');
      expect(themes, hasLength(22));
    });

    for (final theme in themes) {
      for (final scheme in ['light', 'dark']) {
        test('${theme.key} · $scheme', () {
          final all = tokensFor(theme.colors);
          final t = scheme == 'light' ? all.light : all.dark;
          void readable(String fg, String bg, double ratio, String what) =>
              expect(contrast(fg, bg), greaterThanOrEqualTo(ratio), reason: '$what: $fg on $bg in ${theme.key} $scheme');

          readable(t.onPrimary, t.primary, 4.5, 'button text');
          readable(t.onPrimary, t.primaryHover, 4.5, 'pressed button text');
          for (final (name, bg) in [('bg', t.bg), ('card', t.card), ('surface', t.surface)]) {
            readable(t.text, bg, 4.5, 'text on $name');
            readable(t.muted, bg, 4.5, 'muted text on $name');
          }
          readable(t.link, t.bg, 4.5, 'link on bg');
          readable(t.link, t.card, 4.5, 'link on card');
          readable(t.bandText, t.bandBg, 7, 'band text');
          readable(t.bandMuted, t.bandBg, 4.5, 'band muted text');
        });
      }
    }

    test('any brand colour still gets readable buttons', () {
      for (final c in ['#ffffff', '#ffff00', '#00ff00', '#7dd3fc', '#000000']) {
        final t = tokensFor(ThemeColors(primary: c, primaryHover: c, dark: c, accent: c));
        expect(contrast(t.light.onPrimary, t.light.primary), greaterThanOrEqualTo(4.5), reason: c);
        expect(contrast(t.light.bandText, t.light.bandBg), greaterThanOrEqualTo(7), reason: c);
      }
    });
  });

  test('Material themes build for both schemes', () {
    final t = tokensFor(fakeKit().theme.colors);
    final light = buildTheme(t.light, Brightness.light);
    final dark = buildTheme(t.dark, Brightness.dark);
    expect(light.colorScheme.brightness, Brightness.light);
    expect(dark.colorScheme.brightness, Brightness.dark);
    expect(light.extension<KitPalette>()!.primary, colorOf(t.light.primary));
    expect(dark.scaffoldBackgroundColor, colorOf(t.dark.bg));
  });
}
