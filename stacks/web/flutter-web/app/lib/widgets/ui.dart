// Building blocks shaped like kit.css (the Laravel kit's stylesheet): .wrap, .card, .btn, .badge, .alert, .field,
// .grid3, .layout-2, .row, .kv, .tips, .pulse. Sizes are the CSS ones in logical pixels.
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../theme.dart';
import 'feather.dart';

/// The text of a button, link or heading as a node of its own in the page's accessibility tree (Flutter's DOM on the
/// web). Without it Flutter writes the label as text inside the button's or link's own element and clips it to that
/// element's box (cut at the edge of the scrolling page, or narrower than the browser's font); as a child node the
/// label is scaled to its box instead. Screen readers read it the same way (a button's name from its content).
Widget ownNode(Widget child) => Semantics(container: true, child: child);

/// clamp(min, vw% of the page width, max), as kit.css sizes headings and spacing.
double clampVw(BuildContext context, double min, double vw, double max) => (MediaQuery.sizeOf(context).width * vw / 100).clamp(min, max).toDouble();

/// .wrap: 1160 px wide at most, 20 px at the sides.
class PageWrap extends StatelessWidget {
  const PageWrap({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Center(
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 1160),
      // The full width of the wrap (a block), so rows spread out and text starts at the left.
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: SizedBox(width: double.infinity, child: child),
      ),
    ),
  );
}

/// .page: an app page's spacing, inside .wrap.
class AppPage extends StatelessWidget {
  const AppPage({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(top: clampVw(context, 28, 5, 56), bottom: 72),
    child: PageWrap(child: child),
  );
}

/// Text styles of kit.css.
abstract final class KitText {
  static TextStyle h1(BuildContext c, {double? size}) =>
      TextStyle(fontSize: size ?? clampVw(c, 28, 4, 40), fontWeight: FontWeight.w700, height: 1.2, color: KitPalette.of(c).text);
  static TextStyle h2(BuildContext c, {double size = 20}) => TextStyle(fontSize: size, fontWeight: FontWeight.w700, height: 1.2, color: KitPalette.of(c).text);
  static TextStyle h3(BuildContext c) => TextStyle(fontSize: 19, fontWeight: FontWeight.w700, height: 1.2, color: KitPalette.of(c).text);
  static TextStyle muted(BuildContext c, {double size = 16}) => TextStyle(fontSize: size, height: 1.55, color: KitPalette.of(c).muted);
  static TextStyle body(BuildContext c, {double size = 16}) => TextStyle(fontSize: size, height: 1.55, color: KitPalette.of(c).text);
  static const mono = TextStyle(fontFamily: 'monospace', fontSize: 13);
}

/// A heading with the role screen readers expect.
class Heading extends StatelessWidget {
  const Heading(this.text, {super.key, required this.style, this.level = 2, this.bottom = 0.5});

  final String text;
  final TextStyle style;
  final int level;

  /// The space below, in em (h1, h2, h3 { margin: 0 0 .5em }).
  final double bottom;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: (style.fontSize ?? 16) * bottom),
    child: Semantics(
      header: true,
      headingLevel: level,
      child: ownNode(Text(text, style: style)),
    ),
  );
}

/// A paragraph (p { margin: 0 0 1em }).
class Para extends StatelessWidget {
  const Para(this.text, {super.key, this.style, this.bottom = 16});

  final String text;
  final TextStyle? style;
  final double bottom;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: bottom),
    child: Text(text, style: style ?? KitText.body(context)),
  );
}

/// A paragraph of plain text and `code` parts: Para.rich(['Enter the host code (', Code('HOST_ACCESS_CODE'), ').']).
class RichPara extends StatelessWidget {
  const RichPara(this.parts, {super.key, this.style, this.bottom = 16});

  final List<Object> parts;
  final TextStyle? style;
  final double bottom;

  @override
  Widget build(BuildContext context) {
    final base = style ?? KitText.muted(context);
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: Text.rich(
        TextSpan(
          style: base,
          children: [
            for (final p in parts)
              p is Code
                  ? TextSpan(
                      text: p.text,
                      style: base.merge(KitText.mono).copyWith(color: KitPalette.of(context).text),
                    )
                  : TextSpan(text: '$p'),
          ],
        ),
      ),
    );
  }
}

/// Inline code inside a RichPara.
class Code {
  const Code(this.text);
  final String text;
}

/// .card
class KitCard extends StatelessWidget {
  const KitCard({super.key, required this.child, this.padding = const EdgeInsets.all(22), this.color, this.borderColor, this.maxWidth});

  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? color;
  final Color? borderColor;
  final double? maxWidth;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    Widget card = Material(
      color: color ?? p.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: borderColor ?? p.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(padding: padding, child: child),
    );
    if (maxWidth != null) {
      card = ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth!),
        child: card,
      );
    }
    return card;
  }
}

enum BtnKind { primary, secondary, ghost }

/// .btn (.secondary, .ghost, .small)
class KitButton extends StatelessWidget {
  const KitButton(
    this.label, {
    super.key,
    required this.onPressed,
    this.kind = BtnKind.primary,
    this.small = false,
    this.expand = false,
    this.foreground,
    this.buttonKey,
  });

  final String label;
  final VoidCallback? onPressed;
  final BtnKind kind;
  final bool small;

  /// width: 100%
  final bool expand;

  /// .secondary on a photo: white text and border.
  final Color? foreground;
  final Key? buttonKey;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final (bg, hover, fg, side) = switch (kind) {
      BtnKind.primary => (p.primary, p.primaryHover, p.onPrimary, BorderSide.none),
      BtnKind.secondary => (Colors.transparent, Colors.white.withValues(alpha: 0.08), foreground ?? p.text, BorderSide(color: foreground ?? p.text)),
      BtnKind.ghost => (p.card, p.surface, p.text, BorderSide(color: p.border)),
    };
    final style = ButtonStyle(
      backgroundColor: WidgetStateProperty.resolveWith((s) {
        if (s.contains(WidgetState.disabled)) return bg == Colors.transparent ? bg : bg.withValues(alpha: 0.55);
        return s.contains(WidgetState.hovered) ? hover : bg;
      }),
      foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.disabled) ? fg.withValues(alpha: 0.75) : fg),
      overlayColor: WidgetStatePropertyAll(fg.withValues(alpha: 0.06)),
      side: WidgetStatePropertyAll(side),
      elevation: const WidgetStatePropertyAll(0),
      minimumSize: WidgetStatePropertyAll(Size(0, small ? 36 : 44)),
      padding: WidgetStatePropertyAll(
        small ? const EdgeInsets.symmetric(horizontal: 12, vertical: 6) : const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
      ),
      shape: WidgetStatePropertyAll(RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
      textStyle: WidgetStatePropertyAll(TextStyle(fontSize: small ? 14 : 16, fontWeight: FontWeight.w600, height: 1.3)),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      mouseCursor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.disabled) ? SystemMouseCursors.forbidden : SystemMouseCursors.click),
    );
    final button = TextButton(
      key: buttonKey,
      onPressed: onPressed,
      style: style,
      child: ownNode(Text(label, textAlign: TextAlign.center)),
    );
    return expand ? SizedBox(width: double.infinity, child: button) : button;
  }
}

enum BadgeKind { neutral, live, wait, plan }

/// .badge (.live, .wait, .plan)
class KitBadge extends StatelessWidget {
  const KitBadge(this.label, {super.key, this.kind = BadgeKind.neutral});

  final String label;
  final BadgeKind kind;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final (bg, fg, border) = switch (kind) {
      BadgeKind.live => (StatusColors.liveBg, StatusColors.liveText, StatusColors.liveBorder),
      BadgeKind.wait => (StatusColors.waitBg, StatusColors.waitText, StatusColors.waitBorder),
      BadgeKind.plan => (Color.lerp(p.card, p.accent, 0.16)!, p.text, Color.lerp(p.border, p.accent, 0.45)!),
      BadgeKind.neutral => (p.surface, p.text, p.border),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: border),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, height: 1.55, color: fg),
      ),
    );
  }
}

/// .alert (.error)
class KitAlert extends StatelessWidget {
  const KitAlert(this.message, {super.key, this.error = false, this.bottom = 14});

  final String message;
  final bool error;
  final double bottom;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: Semantics(
        liveRegion: true,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: error ? Color.lerp(p.card, StatusColors.error, 0.10) : p.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: error ? StatusColors.error : p.border),
          ),
          child: Text(message, style: KitText.body(context)),
        ),
      ),
    );
  }
}

/// .field: a label over its input.
class KitField extends StatelessWidget {
  const KitField({super.key, required this.label, required this.child});

  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(label, style: KitText.body(context, size: 14).copyWith(fontWeight: FontWeight.w600)),
        const SizedBox(height: 6),
        child,
      ],
    ),
  );
}

/// .input: a text field.
class KitInput extends StatelessWidget {
  const KitInput({
    super.key,
    required this.controller,
    required this.label,
    this.keyboardType,
    this.obscure = false,
    this.maxLength,
    this.lines = 1,
    this.autofill,
    this.onSubmitted,
    this.digitsOnly = false,
    this.hint,
  });

  final TextEditingController controller;

  /// For screen readers (the visible label is the KitField's).
  final String label;
  final TextInputType? keyboardType;
  final bool obscure;
  final int? maxLength;
  final int lines;
  final Iterable<String>? autofill;
  final ValueChanged<String>? onSubmitted;
  final bool digitsOnly;

  /// Shown while the field is empty (the format to type).
  final String? hint;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    child: TextField(
      controller: controller,
      keyboardType: keyboardType,
      obscureText: obscure,
      minLines: lines,
      maxLines: obscure ? 1 : lines,
      autofillHints: autofill,
      onSubmitted: onSubmitted,
      inputFormatters: [if (maxLength != null) LengthLimitingTextInputFormatter(maxLength), if (digitsOnly) FilteringTextInputFormatter.digitsOnly],
      style: KitText.body(context),
      decoration: InputDecoration(
        hintText: hint,
        constraints: BoxConstraints(minHeight: lines > 1 ? 90 : 44),
      ),
    ),
  );
}

/// A grid like `repeat(auto-fit, minmax(min(100%, <min>px), 1fr))`: as many equal columns as fit, the items of a row
/// as tall as the tallest.
class KitGrid extends StatelessWidget {
  const KitGrid({super.key, required this.children, this.min = 260, this.gap = 18, this.rowGap});

  final List<Widget> children;
  final double min;
  final double gap;
  final double? rowGap;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, c) {
      final width = c.maxWidth;
      var cols = ((width + gap) / (min + gap)).floor().clamp(1, children.isEmpty ? 1 : children.length);
      if (min > width) cols = 1;
      final itemWidth = (width - gap * (cols - 1)) / cols;
      final rows = <Widget>[];
      for (var i = 0; i < children.length; i += cols) {
        final row = children.sublist(i, (i + cols).clamp(0, children.length));
        rows.add(
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (var j = 0; j < row.length; j++) ...[if (j > 0) SizedBox(width: gap), SizedBox(width: itemWidth, child: row[j])],
              ],
            ),
          ),
        );
      }
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < rows.length; i++) ...[if (i > 0) SizedBox(height: rowGap ?? gap), rows[i]],
        ],
      );
    },
  );
}

/// .layout-2: two columns (1.4 : 1) from 900 px, one below.
class TwoColumns extends StatelessWidget {
  const TwoColumns({super.key, required this.left, required this.right});

  final Widget left;
  final Widget right;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, c) {
      if (MediaQuery.sizeOf(context).width <= 900) {
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [left, const SizedBox(height: 24), right]);
      }
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(flex: 14, child: left),
          const SizedBox(width: 24),
          Expanded(flex: 10, child: right),
        ],
      );
    },
  );
}

/// .list: a column with 12 px between its items.
class KitList extends StatelessWidget {
  const KitList({super.key, required this.children, this.gap = 12});

  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (var i = 0; i < children.length; i++) ...[if (i > 0) SizedBox(height: gap), children[i]],
    ],
  );
}

/// .row: who (a name over a muted line) and actions, wrapping below when they do not fit.
class ListRow extends StatelessWidget {
  const ListRow({
    super.key,
    required this.title,
    this.subtitle,
    this.trailing = const [],
    this.titleStyle,
    this.outlined = false,
    this.onTap,
    this.enabled = true,
    this.selected,
  });

  final String title;
  final String? subtitle;
  final List<Widget> trailing;
  final TextStyle? titleStyle;
  final bool outlined;
  final VoidCallback? onTap;
  final bool enabled;

  /// A pressed session pick (outline: 3px solid primary).
  final bool? selected;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final who = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(title, style: (titleStyle ?? KitText.body(context)).copyWith(fontWeight: FontWeight.w700)),
        if (subtitle != null) Text(subtitle!, style: KitText.muted(context)),
      ],
    );
    final content = Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 16,
      runSpacing: 10,
      children: [
        who,
        if (trailing.isNotEmpty) Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: trailing),
      ],
    );
    final box = Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      decoration: BoxDecoration(
        color: p.card,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.border),
      ),
      child: content,
    );
    if (onTap == null && selected == null) return box;
    return Semantics(
      button: true,
      selected: selected ?? false,
      enabled: enabled,
      child: Opacity(
        opacity: enabled ? 1 : 0.55,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: enabled ? onTap : null,
            mouseCursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.forbidden,
            borderRadius: BorderRadius.circular(12),
            child: Container(
              foregroundDecoration: selected == true
                  ? BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.primary, width: 3),
                    )
                  : null,
              child: ownNode(box),
            ),
          ),
        ),
      ),
    );
  }
}

/// .kv: labels and values side by side (14 px).
class KeyValues extends StatelessWidget {
  const KeyValues(this.pairs, {super.key});

  final List<(String, Widget)> pairs;

  @override
  Widget build(BuildContext context) => Table(
    columnWidths: const {0: IntrinsicColumnWidth(), 1: FlexColumnWidth()},
    defaultVerticalAlignment: TableCellVerticalAlignment.top,
    children: [
      for (final (k, v) in pairs)
        TableRow(
          children: [
            Padding(
              padding: const EdgeInsets.only(right: 14, bottom: 6),
              child: Text(k, style: KitText.muted(context, size: 14)),
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: DefaultTextStyle.merge(style: const TextStyle(fontSize: 14), child: v),
            ),
          ],
        ),
    ],
  );
}

/// .tips: a muted bullet list.
class Tips extends StatelessWidget {
  const Tips(this.items, {super.key});

  final List<String> items;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 4, bottom: 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final t in items)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('•  ', style: KitText.muted(context)),
              Expanded(child: Text(t, style: KitText.muted(context))),
            ],
          ),
      ],
    ),
  );
}

/// .pulse: the waiting room's breathing dot.
class Pulse extends StatefulWidget {
  const Pulse({super.key});

  @override
  State<Pulse> createState() => _PulseState();
}

class _PulseState extends State<Pulse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final color = KitPalette.of(context).primary;
    return ExcludeSemantics(
      child: Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 20),
        child: AnimatedBuilder(
          animation: _c,
          builder: (context, _) {
            final t = 0.5 - 0.5 * (2 * (_c.value - 0.5)).abs(); // 0 → 0.5 → 0
            return Transform.scale(
              scale: 0.9 + 0.2 * t,
              child: Container(
                width: 64,
                height: 64,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: color.withValues(alpha: 0.55 + 0.8 * t),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// .ico: an icon on a tinted tile (44 × 44).
class IconTile extends StatelessWidget {
  const IconTile(this.icon, {super.key, this.onBand = false, this.child});

  final String icon;
  final bool onBand;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Container(
      width: 44,
      height: 44,
      margin: const EdgeInsets.only(bottom: 14),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(color: onBand ? Colors.white.withValues(alpha: 0.12) : p.iconTint, borderRadius: BorderRadius.circular(12)),
      alignment: Alignment.center,
      child: child ?? FeatherIcon(icon, size: 22, color: onBand ? Colors.white : p.link),
    );
  }
}

/// .pay-test: a note with the accent line at its left.
class SideNote extends StatelessWidget {
  const SideNote(this.text, {super.key, this.top = 12});

  final String text;
  final double top;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Padding(
      padding: EdgeInsets.only(top: top),
      child: Container(
        padding: const EdgeInsets.only(left: 10),
        decoration: BoxDecoration(
          border: Border(left: BorderSide(color: p.accent, width: 3)),
        ),
        child: Text(text, style: KitText.muted(context, size: 14)),
      ),
    );
  }
}

/// A checkbox with its text (.switch, .chip).
class CheckLine extends StatelessWidget {
  const CheckLine({super.key, required this.value, required this.onChanged, required this.label, this.enabled = true});

  final bool value;
  final ValueChanged<bool> onChanged;
  final String label;
  final bool enabled;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: InkWell(
      onTap: enabled ? () => onChanged(!value) : null,
      borderRadius: BorderRadius.circular(6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 22,
            height: 24,
            child: Checkbox(value: value, onChanged: enabled ? (v) => onChanged(v ?? false) : null),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(top: 1),
              child: Text(label, style: KitText.body(context)),
            ),
          ),
        ],
      ),
    ),
  );
}
