// Building blocks shared by the screens, styled like the web kit (cards, alerts, badges, the brand mark).
import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../theme.dart';
import 'feather.dart';

/// A bordered card with the web kit's padding.
class KitCard extends StatelessWidget {
  const KitCard({super.key, required this.child, this.padding = const EdgeInsets.all(20), this.color, this.borderColor});

  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? color;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    // A Material (not a DecoratedBox), so switches and list tiles inside show their ink.
    return Material(
      color: color ?? p.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: borderColor ?? p.border)),
      clipBehavior: Clip.antiAlias,
      child: Padding(padding: padding, child: child),
    );
  }
}

enum AlertKind { info, error }

/// An inline message: errors in red, notes on the surface colour.
class KitAlert extends StatelessWidget {
  const KitAlert(this.message, {super.key, this.kind = AlertKind.info, this.action});

  final String message;
  final AlertKind kind;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final error = kind == AlertKind.error;
    return Semantics(
      liveRegion: true,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: error ? Color.alphaBlend(StatusColors.error.withValues(alpha: 0.10), p.card) : p.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: error ? StatusColors.error : p.border),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 1, right: 10),
              child: FeatherIcon(error ? 'alert-circle' : 'info', size: 18, color: error ? StatusColors.error : p.link),
            ),
            Expanded(child: Text(message, style: TextStyle(color: p.text, height: 1.35))),
            if (action != null) Padding(padding: const EdgeInsets.only(left: 8), child: action),
          ],
        ),
      ),
    );
  }
}

enum BadgeKind { neutral, live, wait }

class StatusBadge extends StatelessWidget {
  const StatusBadge(this.label, {super.key, this.kind = BadgeKind.neutral});

  final String label;
  final BadgeKind kind;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final (bg, fg, border) = switch (kind) {
      BadgeKind.live => (StatusColors.liveBg, StatusColors.liveText, StatusColors.liveBorder),
      BadgeKind.wait => (StatusColors.waitBg, StatusColors.waitText, StatusColors.waitBorder),
      BadgeKind.neutral => (p.surface, p.text, p.border),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999), border: Border.all(color: border)),
      child: Text(label, style: TextStyle(color: fg, fontSize: 13, fontWeight: FontWeight.w600)),
    );
  }
}

/// Centered spinner with a line of text.
class LoadingView extends StatelessWidget {
  const LoadingView({super.key, this.label = 'Loading…'});

  final String label;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 3)),
            const SizedBox(height: 14),
            Text(label, style: TextStyle(color: p.muted), textAlign: TextAlign.center),
          ],
        ),
      ),
    );
  }
}

/// The brand mark: the theme's logo, or its Feather icon on the primary colour.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 34});

  final double size;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final theme = context.kit.theme;
    final logo = theme.logo;
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: logo != null ? Colors.white : p.primary,
          borderRadius: BorderRadius.circular(size * 0.28),
        ),
        clipBehavior: Clip.antiAlias,
        alignment: Alignment.center,
        child: logo != null && logo.startsWith('http')
            ? Image.network(logo, width: size, height: size, fit: BoxFit.contain,
                errorBuilder: (_, _, _) => FeatherIcon(theme.icon, size: size * 0.55, color: p.primary))
            : FeatherIcon(theme.icon, size: size * 0.55, color: p.onPrimary),
      ),
    );
  }
}

/// App bar title: brand mark and the app's name.
class BrandTitle extends StatelessWidget {
  const BrandTitle({super.key});

  @override
  Widget build(BuildContext context) {
    final name = context.kit.appName;
    return Semantics(
      label: '$name, home',
      header: true,
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const BrandMark(),
          const SizedBox(width: 10),
          Flexible(child: Text(name, overflow: TextOverflow.ellipsis)),
        ],
      ),
    );
  }
}

/// Page heading and its line of text.
class PageHead extends StatelessWidget {
  const PageHead(this.title, {super.key, this.text, this.trailing});

  final String title;
  final String? text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final t = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(header: true, child: Text(title, style: t.headlineMedium)),
                if (text != null && text!.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(text!, style: t.bodyLarge?.copyWith(color: p.muted, height: 1.4)),
                ],
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

/// Card heading.
class CardTitle extends StatelessWidget {
  const CardTitle(this.title, {super.key, this.trailing});

  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Row(
          children: [
            Flexible(child: Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontSize: 20)))),
            if (trailing != null) ...[const SizedBox(width: 10), trailing!],
          ],
        ),
      );
}

/// Label / value rows (When, Length, Name ...).
class KeyValues extends StatelessWidget {
  const KeyValues(this.rows, {super.key});

  final List<(String, String)> rows;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Table(
      columnWidths: const {0: IntrinsicColumnWidth(), 1: FlexColumnWidth()},
      defaultVerticalAlignment: TableCellVerticalAlignment.top,
      children: [
        for (final (k, v) in rows)
          TableRow(children: [
            Padding(padding: const EdgeInsets.only(right: 14, bottom: 6), child: Text(k, style: TextStyle(color: p.muted, fontSize: 14))),
            Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(v, style: const TextStyle(fontSize: 14))),
          ]),
      ],
    );
  }
}

/// A list row with the web kit's border (people, sessions, events).
class KitRow extends StatelessWidget {
  const KitRow({super.key, required this.title, this.subtitle, this.trailing, this.onTap, this.selected = false, this.enabled = true, this.semanticsLabel});

  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool selected;
  final bool enabled;
  final String? semanticsLabel;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final body = Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      decoration: BoxDecoration(
        color: p.card,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: selected ? p.primary : p.border, width: selected ? 2.5 : 1),
      ),
      child: Opacity(
        opacity: enabled ? 1 : 0.55,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 16,
          runSpacing: 10,
          children: [
            ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 120),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                  if (subtitle != null && subtitle!.isNotEmpty)
                    Padding(padding: const EdgeInsets.only(top: 2), child: Text(subtitle!, style: TextStyle(color: p.muted, fontSize: 14))),
                ],
              ),
            ),
            ?trailing,
          ],
        ),
      ),
    );
    if (onTap == null) return body;
    return Semantics(
      button: true,
      selected: selected,
      enabled: enabled,
      label: semanticsLabel,
      child: Material(
        color: Colors.transparent,
        child: InkWell(borderRadius: BorderRadius.circular(12), onTap: enabled ? onTap : null, child: body),
      ),
    );
  }
}

/// The page's scrolling body with the web kit's spacing and a readable width on tablets.
class PageBody extends StatelessWidget {
  const PageBody({super.key, required this.children, this.onRefresh, this.padding = const EdgeInsets.fromLTRB(18, 22, 18, 40)});

  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final list = ListView(
      padding: padding,
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
          ),
        ),
      ],
    );
    return onRefresh == null ? list : RefreshIndicator(onRefresh: onRefresh!, child: list);
  }
}

const gap = SizedBox(height: 16);
const gapSmall = SizedBox(height: 10);
