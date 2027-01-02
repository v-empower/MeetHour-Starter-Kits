// The page frame, as the other web kits have it: the header (brand, "How it works", the booking link, the host link, the
// light / dark switch) stays at the top; the page and the footer (credits, demo mode) scroll under it.
import 'package:flutter/rendering.dart';
import 'package:material_ui/material_ui.dart';

import '../app.dart';
import '../platform/browser.dart' as browser;
import '../router.dart';
import '../theme.dart';
import 'feather.dart';
import 'ui.dart';

class KitFrame extends StatelessWidget {
  const KitFrame({super.key, required this.title, required this.child});

  /// The page's part of the browser tab title ("Book" → "Book · Clinic").
  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    return Title(
      title: title.isEmpty ? kit.appName : '$title · ${kit.appName}',
      color: p.primary,
      child: Scaffold(
        backgroundColor: p.bg,
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const KitHeader(),
            Expanded(
              child: SingleChildScrollView(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [child, const KitFooter()]),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A link to a page of the kit (an <a href> for screen readers and the browser).
class KitLink extends StatefulWidget {
  const KitLink({super.key, required this.label, required this.href, this.style, this.padding = EdgeInsets.zero, this.hoverColor, this.underline = false});

  final String label;
  final String href;
  final TextStyle? style;
  final EdgeInsets padding;
  final Color? hoverColor;
  final bool underline;

  @override
  State<KitLink> createState() => _KitLinkState();
}

class _KitLinkState extends State<KitLink> {
  bool _hover = false;

  void _open() {
    if (widget.href.startsWith('http')) {
      browser.goToUrl(widget.href);
    } else {
      context.go(widget.href);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final style = widget.style ?? TextStyle(color: p.link, decoration: widget.underline ? TextDecoration.underline : null, decorationColor: p.link);
    return Semantics(
      link: true,
      linkUrl: Uri.parse(widget.href),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: GestureDetector(
          onTap: _open,
          child: Container(
            padding: widget.padding,
            decoration: BoxDecoration(color: _hover ? widget.hoverColor : null, borderRadius: BorderRadius.circular(8)),
            child: ownNode(Text(widget.label, style: style)),
          ),
        ),
      ),
    );
  }
}

class KitHeader extends StatelessWidget {
  const KitHeader({super.key});

  static const _navStyle = TextStyle(fontSize: 15, height: 1.55);

  @override
  Widget build(BuildContext context) {
    final scope = KitScope.of(context);
    final kit = scope.kit;
    final p = KitPalette.of(context);
    final width = MediaQuery.sizeOf(context).width;
    final u = kit.useCase;
    final links = <(String, String)>[if (width > 560) ('How it works', '/#how'), if (kit.hasBooking) (kit.bookTitle, '/book'), (u.hostLabel, '/host')];
    final toggleLabel = scope.dark ? 'Use light mode' : 'Use dark mode';
    final nav = Wrap(
      alignment: WrapAlignment.end,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 4,
      runSpacing: 4,
      children: [
        for (final (label, href) in links)
          KitLink(
            label: label,
            href: href,
            style: _navStyle.copyWith(color: p.text),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            hoverColor: p.surface,
          ),
        // A switch for screen readers ("Dark mode", on or off); the icon shows what a click gives.
        Semantics(
          toggled: scope.dark,
          label: 'Dark mode',
          onTap: scope.toggleScheme,
          excludeSemantics: true,
          child: Tooltip(
            message: toggleLabel,
            child: Material(
              color: p.card,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
                side: BorderSide(color: p.border),
              ),
              child: InkWell(
                key: const ValueKey('theme-toggle'),
                borderRadius: BorderRadius.circular(10),
                onTap: scope.toggleScheme,
                child: SizedBox(width: 38, height: 38, child: FeatherIcon(scope.dark ? 'sun' : 'moon', size: 18, color: p.text)),
              ),
            ),
          ),
        ),
      ],
    );
    final brand = Semantics(
      link: true,
      linkUrl: Uri.parse('/'),
      onTap: () => context.go('/'),
      child: Semantics(
        container: true,
        label: '${kit.appName}, home',
        excludeSemantics: true,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          child: GestureDetector(
            onTap: () => context.go('/'),
            // 50 px tall: the link's text for screen readers (two lines at most) fits its box.
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  BrandMark(size: 36),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      kit.appName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: p.text),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    return Container(
      decoration: BoxDecoration(
        color: p.bg,
        border: Border(bottom: BorderSide(color: p.border)),
      ),
      child: PageWrap(
        child: _HeaderLayout(brand: brand, nav: nav),
      ),
    );
  }
}

/// The header's flex-wrap: brand at the left and links at the right on one line (64 px tall at least), or the links
/// under the brand, at the right, when both do not fit. Decided at layout time, so it follows the real font widths.
class _HeaderLayout extends MultiChildRenderObjectWidget {
  _HeaderLayout({required Widget brand, required Widget nav}) : super(children: [brand, nav]);

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderHeaderLayout();
}

class _HeaderParentData extends ContainerBoxParentData<RenderBox> {}

class _RenderHeaderLayout extends RenderBox
    with ContainerRenderObjectMixin<RenderBox, _HeaderParentData>, RenderBoxContainerDefaultsMixin<RenderBox, _HeaderParentData> {
  static const _gap = 16.0;
  static const _minHeight = 64.0;

  /// Under the brand when wrapped: 16 px below its 36 px mark (the brand box is 50 px tall).
  static const _rowGap = 2.0;

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _HeaderParentData) child.parentData = _HeaderParentData();
  }

  @override
  void performLayout() {
    final brand = firstChild!;
    final nav = childAfter(brand)!;
    final width = constraints.maxWidth;
    // The links on one line: a real layout without a width limit (a Wrap's intrinsic width leaves out some children).
    nav.layout(const BoxConstraints(), parentUsesSize: true);
    final navWidth = nav.size.width;
    final oneLine = brand.getMaxIntrinsicWidth(double.infinity) + _gap + navWidth <= width;
    final brandData = brand.parentData! as _HeaderParentData;
    final navData = nav.parentData! as _HeaderParentData;
    if (oneLine) {
      brand.layout(BoxConstraints(maxWidth: width - _gap - nav.size.width), parentUsesSize: true);
      final height = [_minHeight, brand.size.height, nav.size.height].reduce((a, b) => a > b ? a : b);
      brandData.offset = Offset(0, (height - brand.size.height) / 2);
      navData.offset = Offset(width - nav.size.width, (height - nav.size.height) / 2);
      size = constraints.constrain(Size(width, height));
    } else {
      brand.layout(BoxConstraints(maxWidth: width), parentUsesSize: true);
      nav.layout(BoxConstraints(maxWidth: width), parentUsesSize: true);
      brandData.offset = Offset.zero;
      navData.offset = Offset(width - nav.size.width, brand.size.height + _rowGap);
      final height = brand.size.height + _rowGap + nav.size.height;
      size = constraints.constrain(Size(width, height < _minHeight ? _minHeight : height));
    }
  }

  @override
  void paint(PaintingContext context, Offset offset) => defaultPaint(context, offset);

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) => defaultHitTestChildren(result, position: position);
}

/// The brand's square: its logo (My brand kits) or the theme's icon on the primary colour.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 36});

  final double size;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final logo = kit.theme.logo;
    return Container(
      width: size,
      height: size,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(color: logo != null ? Colors.white : p.primary, borderRadius: BorderRadius.circular(10)),
      alignment: Alignment.center,
      child: logo != null
          ? Image.network(
              logo,
              width: size,
              height: size,
              fit: BoxFit.contain,
              webHtmlElementStrategy: WebHtmlElementStrategy.fallback,
              errorBuilder: (_, _, _) => FeatherIcon(kit.theme.icon, size: 20, color: p.primary),
            )
          : FeatherIcon(kit.theme.icon, size: 20, color: p.onPrimary),
    );
  }
}

class KitFooter extends StatelessWidget {
  const KitFooter({super.key});

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final style = TextStyle(fontSize: 14, height: 1.55, color: p.muted);
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 28),
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: p.border)),
      ),
      child: PageWrap(
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          spacing: 24,
          runSpacing: 10,
          children: [
            Text('© ${DateTime.now().year} ${kit.appName}${kit.isDemo ? ' · Demo mode' : ''}', style: style),
            // White-label kits show no Meet Hour branding.
            if (kit.useCase.whiteLabel)
              Text('Photo: Unsplash', style: style)
            else
              Text.rich(
                TextSpan(
                  style: style,
                  children: [
                    const TextSpan(text: 'Video meetings by '),
                    WidgetSpan(
                      alignment: PlaceholderAlignment.baseline,
                      baseline: TextBaseline.alphabetic,
                      child: KitLink(
                        label: 'Meet Hour',
                        href: 'https://meethour.io',
                        style: style.copyWith(color: p.link),
                      ),
                    ),
                    const TextSpan(text: ' · Photo: Unsplash'),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
