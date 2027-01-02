// Theme tokens (light and dark) from the dashboard theme palette: the same colour maths as the server's src/theme.js
// (the CSS variables of kit.css) and the Flutter mobile app, so these pages look like the other web kits. The pages
// follow the browser's light / dark setting unless the header switch picked one.
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'kit/catalog.dart';

typedef Rgb = (int, int, int);

Rgb hexToRgb(String hex) {
  var h = hex.replaceAll('#', '').trim();
  if (h.length == 3) h = h.split('').map((c) => '$c$c').join();
  final n = int.tryParse(h.length >= 6 ? h.substring(0, 6) : h, radix: 16);
  if (n == null || h.length < 6) return (0, 0, 0);
  return ((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

String rgbToHex(double r, double g, double b) {
  String part(double v) => v.round().clamp(0, 255).toRadixString(16).padLeft(2, '0');
  return '#${part(r)}${part(g)}${part(b)}';
}

/// Mix colour [a] with [b]; amount 0 = a, 1 = b.
String mix(String a, String b, double amount) {
  final (r1, g1, b1) = hexToRgb(a);
  final (r2, g2, b2) = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * amount, g1 + (g2 - g1) * amount, b1 + (b2 - b1) * amount);
}

/// WCAG relative luminance.
double luminance(String hex) {
  double channel(int v) {
    final s = v / 255;
    return s <= 0.03928 ? s / 12.92 : math.pow((s + 0.055) / 1.055, 2.4).toDouble();
  }

  final (r, g, b) = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/// WCAG contrast ratio of two colours (1 to 21).
double contrast(String a, String b) {
  final l1 = luminance(a);
  final l2 = luminance(b);
  final hi = math.max(l1, l2);
  final lo = math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/// Darken (towards black) until text on the colour reaches the contrast ratio.
String readableOn(String color, String text, [double ratio = 4.5]) {
  var c = color;
  for (var i = 0; i < 20 && contrast(c, text) < ratio; i++) {
    c = mix(c, '#000000', 0.08);
  }
  return c;
}

Color colorOf(String hex) {
  final (r, g, b) = hexToRgb(hex);
  return Color.fromARGB(255, r, g, b);
}

/// One scheme's tokens, named as the web kit's CSS variables.
@immutable
class KitTokens {
  const KitTokens({
    required this.primary,
    required this.primaryHover,
    required this.onPrimary,
    required this.accent,
    required this.brandDark,
    required this.link,
    required this.bg,
    required this.surface,
    required this.card,
    required this.text,
    required this.muted,
    required this.border,
    required this.bandBg,
    required this.bandText,
    required this.bandMuted,
  });

  final String primary;
  final String primaryHover;
  final String onPrimary;
  final String accent;
  final String brandDark;
  final String link;
  final String bg;
  final String surface;
  final String card;
  final String text;
  final String muted;
  final String border;
  final String bandBg;
  final String bandText;
  final String bandMuted;

  KitTokens copyWith({
    String? link,
    String? bg,
    String? surface,
    String? card,
    String? text,
    String? muted,
    String? border,
    String? bandBg,
    String? bandMuted,
  }) => KitTokens(
    primary: primary,
    primaryHover: primaryHover,
    onPrimary: onPrimary,
    accent: accent,
    brandDark: brandDark,
    link: link ?? this.link,
    bg: bg ?? this.bg,
    surface: surface ?? this.surface,
    card: card ?? this.card,
    text: text ?? this.text,
    muted: muted ?? this.muted,
    border: border ?? this.border,
    bandBg: bandBg ?? this.bandBg,
    bandText: bandText,
    bandMuted: bandMuted ?? this.bandMuted,
  );

  /// The tokens under the web kit's CSS variable names (`--primary` ...).
  Map<String, String> toCssVars() => {
    '--primary': primary,
    '--primary-hover': primaryHover,
    '--on-primary': onPrimary,
    '--accent': accent,
    '--brand-dark': brandDark,
    '--link': link,
    '--bg': bg,
    '--surface': surface,
    '--card': card,
    '--text': text,
    '--muted': muted,
    '--border': border,
    '--band-bg': bandBg,
    '--band-text': bandText,
    '--band-muted': bandMuted,
  };
}

/// The light and dark tokens of a theme (the web kit's tokens()).
({KitTokens light, KitTokens dark}) tokensFor(ThemeColors colors) {
  const onPrimary = '#ffffff';
  final light = KitTokens(
    primary: readableOn(colors.primary, onPrimary, 4.5),
    primaryHover: readableOn(colors.primaryHover, onPrimary, 4.5),
    onPrimary: onPrimary,
    accent: colors.accent,
    brandDark: colors.dark,
    link: readableOn(colors.primary, '#ffffff', 4.5),
    bg: '#ffffff',
    surface: mix(colors.primary, '#ffffff', 0.94),
    card: '#ffffff',
    text: '#0f172a',
    muted: '#475569',
    border: mix(colors.primary, '#e2e8f0', 0.8),
    bandBg: readableOn(colors.dark, '#ffffff', 7),
    bandText: '#ffffff',
    bandMuted: mix(colors.primary, '#ffffff', 0.82),
  );
  final darkBg = mix(colors.dark, '#000000', 0.55);
  final dark = light.copyWith(
    link: mix(colors.primary, '#ffffff', 0.45),
    bg: darkBg,
    surface: mix(darkBg, '#ffffff', 0.05),
    card: mix(darkBg, '#ffffff', 0.08),
    text: '#e5e7eb',
    muted: '#a3adbb',
    border: mix(darkBg, '#ffffff', 0.16),
    bandBg: mix(darkBg, '#ffffff', 0.04),
    bandMuted: '#cbd5e1',
  );
  return (light: light, dark: dark);
}

/// The kit's colours inside widgets: `KitPalette.of(context).surface` ...
@immutable
class KitPalette extends ThemeExtension<KitPalette> {
  const KitPalette({
    required this.tokens,
    required this.brightness,
    required this.primary,
    required this.primaryHover,
    required this.onPrimary,
    required this.accent,
    required this.brandDark,
    required this.link,
    required this.bg,
    required this.surface,
    required this.card,
    required this.text,
    required this.muted,
    required this.border,
    required this.bandBg,
    required this.bandText,
    required this.bandMuted,
    required this.kicker,
    required this.iconTint,
  });

  factory KitPalette.from(KitTokens t, Brightness brightness) => KitPalette(
    tokens: t,
    brightness: brightness,
    primary: colorOf(t.primary),
    primaryHover: colorOf(t.primaryHover),
    onPrimary: colorOf(t.onPrimary),
    accent: colorOf(t.accent),
    brandDark: colorOf(t.brandDark),
    link: colorOf(t.link),
    bg: colorOf(t.bg),
    surface: colorOf(t.surface),
    card: colorOf(t.card),
    text: colorOf(t.text),
    muted: colorOf(t.muted),
    border: colorOf(t.border),
    bandBg: colorOf(t.bandBg),
    bandText: colorOf(t.bandText),
    bandMuted: colorOf(t.bandMuted),
    // The hero kicker: the accent lightened (color-mix(accent 70%, #fff) on the web).
    kicker: colorOf(mix(t.accent, '#ffffff', 0.3)),
    // Feature icon tiles: the primary at 12% over the card.
    iconTint: colorOf(mix(t.card, t.primary, 0.12)),
  );

  final KitTokens tokens;
  final Brightness brightness;
  final Color primary;
  final Color primaryHover;
  final Color onPrimary;
  final Color accent;
  final Color brandDark;
  final Color link;
  final Color bg;
  final Color surface;
  final Color card;
  final Color text;
  final Color muted;
  final Color border;
  final Color bandBg;
  final Color bandText;
  final Color bandMuted;
  final Color kicker;
  final Color iconTint;

  static KitPalette of(BuildContext context) => Theme.of(context).extension<KitPalette>()!;

  @override
  KitPalette copyWith() => this;

  @override
  KitPalette lerp(ThemeExtension<KitPalette>? other, double t) => t < 0.5 || other is! KitPalette ? this : other;
}

/// Status colours shared by both schemes (the web kit's badge colours).
abstract final class StatusColors {
  static const liveBg = Color(0xFFDCFCE7);
  static const liveText = Color(0xFF14532D);
  static const liveBorder = Color(0xFF86EFAC);
  static const waitBg = Color(0xFFFEF3C7);
  static const waitText = Color(0xFF78350F);
  static const waitBorder = Color(0xFFFCD34D);
  static const error = Color(0xFFDC2626);
}

/// Material theme from the tokens of one scheme, sized like kit.css (16 px text, 10 px corners, 44 px controls).
ThemeData buildTheme(KitTokens t, Brightness brightness) {
  final palette = KitPalette.from(t, brightness);
  final scheme = ColorScheme(
    brightness: brightness,
    primary: palette.primary,
    onPrimary: palette.onPrimary,
    secondary: palette.accent,
    onSecondary: contrast(t.accent, '#ffffff') >= contrast(t.accent, '#0f172a') ? Colors.white : const Color(0xFF0F172A),
    error: StatusColors.error,
    onError: Colors.white,
    surface: palette.bg,
    onSurface: palette.text,
    onSurfaceVariant: palette.muted,
    surfaceContainerLowest: palette.bg,
    surfaceContainerLow: palette.surface,
    surfaceContainer: palette.card,
    surfaceContainerHigh: palette.card,
    surfaceContainerHighest: palette.card,
    outline: palette.border,
    outlineVariant: palette.border,
  );
  final radius = BorderRadius.circular(10);
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, brightness: brightness);
  final body = TextStyle(fontSize: 16, height: 1.55, color: palette.text);
  final text = base.textTheme.apply(bodyColor: palette.text, displayColor: palette.text).copyWith(bodyMedium: body, bodyLarge: body);
  OutlineInputBorder border(Color c, [double w = 1]) => OutlineInputBorder(
    borderRadius: radius,
    borderSide: BorderSide(color: c, width: w),
  );
  return base.copyWith(
    scaffoldBackgroundColor: palette.bg,
    canvasColor: palette.bg,
    extensions: [palette],
    textTheme: text,
    visualDensity: VisualDensity.standard,
    materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: palette.card,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      border: border(palette.border),
      enabledBorder: border(palette.border),
      focusedBorder: border(palette.accent, 2),
      errorBorder: border(StatusColors.error),
      hintStyle: TextStyle(color: palette.muted),
    ),
    textSelectionTheme: TextSelectionThemeData(cursorColor: palette.text, selectionColor: palette.accent.withValues(alpha: 0.35)),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? palette.primary : null),
      checkColor: WidgetStatePropertyAll(palette.onPrimary),
      side: BorderSide(color: palette.muted, width: 1.5),
      visualDensity: VisualDensity.compact,
    ),
    radioTheme: RadioThemeData(
      fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? palette.primary : palette.muted),
      visualDensity: VisualDensity.compact,
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: palette.link),
    tooltipTheme: TooltipThemeData(waitDuration: const Duration(milliseconds: 600)),
  );
}
