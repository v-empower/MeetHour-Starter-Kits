// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell products or take gifts), the theme's two feature sections and "How it works". The same page as
// the web kit's home.
import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../kit/catalog.dart';
import '../kit/fill.dart';
import '../storage/kit_store.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/feather.dart';
import '../widgets/problem_panel.dart';
import 'shop.dart';
import 'waiting_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.onCta});

  /// The call to action: the booking tab, or the host tab when guests do not book in this use case.
  final VoidCallback onCta;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _howKey = GlobalKey();
  List<SavedBooking> _saved = const [];
  late final SavedBookings _bookings = context.services.bookings;

  @override
  void initState() {
    super.initState();
    _bookings.addListener(_loadSaved);
    _loadSaved();
  }

  @override
  void dispose() {
    _bookings.removeListener(_loadSaved);
    super.dispose();
  }

  Future<void> _loadSaved() async {
    final saved = await _bookings.upcoming();
    if (mounted) setState(() => _saved = saved);
  }

  void _showHow() {
    final ctx = _howKey.currentContext;
    if (ctx != null) Scrollable.ensureVisible(ctx, duration: const Duration(milliseconds: 400), curve: Curves.easeOutCubic);
  }

  Future<void> _openBooking(SavedBooking b) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => WaitingScreen(bookingId: b.id, token: b.token)));
    _loadSaved();
  }

  @override
  Widget build(BuildContext context) {
    final scope = context.scope;
    final kit = scope.kit;
    final t = kit.theme;
    final u = kit.useCase;
    final p = KitPalette.of(context);
    final text = Theme.of(context).textTheme;
    final demo = scope.services.serverConfig?.isDemo ?? false;
    final offline = scope.server is ServerOffline;

    return RefreshIndicator(
      onRefresh: () async {
        await scope.services.connect();
        await _loadSaved();
      },
      child: ListView(
        padding: EdgeInsets.zero,
        children: [
          if (offline)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 4),
              child: ProblemPanel(error: (scope.server as ServerOffline).error, onRetry: scope.services.connect, compact: true),
            ),
          HeroBanner(demo: demo, onCta: widget.onCta, onHow: _showHow),
          if (_saved.isNotEmpty)
            _Section(
              color: p.bg,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionTitle('Your ${kit.vars['nounPlural']}'),
                  const SizedBox(height: 12),
                  for (final b in _saved) ...[
                    KitRow(
                      title: b.title.isEmpty ? kit.fill('{noun}') : b.title,
                      subtitle: '${formatTime(b.startsAt)} · ${b.name}',
                      trailing: FeatherIcon('chevron-right', color: p.muted),
                      onTap: () => _openBooking(b),
                    ),
                    gapSmall,
                  ],
                ],
              ),
            ),
          if (u.sellsProducts && !offline) _Section(color: p.bg, child: const ShopSection()),
          _Section(
            color: p.surface,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionTitle(t.texts.featuresTitle),
                _Lead(t.texts.featuresText),
                for (final (i, (title, body)) in t.texts.features.indexed) ...[
                  _FeatureCard(icon: i < t.featureIcons.length ? t.featureIcons[i] : 'check', title: title, text: body),
                  if (i < t.texts.features.length - 1) const SizedBox(height: 14),
                ],
              ],
            ),
          ),
          _Section(
            key: _howKey,
            color: p.bg,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const _SectionTitle('How it works'),
                _Lead(u.summary),
                for (final (i, (title, body)) in u.copy.steps.indexed) ...[
                  _StepCard(number: i + 1, title: kit.fill(title), text: kit.fill(body)),
                  if (i < u.copy.steps.length - 1) const SizedBox(height: 14),
                ],
              ],
            ),
          ),
          _Section(
            color: p.bandBg,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionTitle(t.texts.videoTitle, color: p.bandText),
                _Lead(t.texts.videoText, color: p.bandMuted),
                for (final (i, (title, body)) in t.texts.videoFeatures.indexed) ...[
                  _FeatureCard(
                    icon: i < t.videoFeatureIcons.length ? t.videoFeatureIcons[i] : 'video',
                    title: title,
                    text: body,
                    onBand: true,
                  ),
                  if (i < t.texts.videoFeatures.length - 1) const SizedBox(height: 14),
                ],
                const SizedBox(height: 28),
                Text(t.summary, style: text.bodyLarge?.copyWith(color: p.bandText, height: 1.4)),
                const SizedBox(height: 14),
                Align(
                  alignment: Alignment.centerLeft,
                  child: FilledButton(onPressed: widget.onCta, child: Text(kit.fill(u.copy.cta))),
                ),
              ],
            ),
          ),
          _Footer(appName: kit.appName, demo: demo, whiteLabel: u.whiteLabel),
        ],
      ),
    );
  }
}

/// The banner: the theme photo from the kit's web server under a dark gradient, or a gradient in the theme colours
/// while it loads or when it cannot.
class HeroBanner extends StatelessWidget {
  const HeroBanner({super.key, required this.demo, required this.onCta, required this.onHow});

  final bool demo;
  final VoidCallback onCta;
  final VoidCallback onHow;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final t = kit.theme;
    final p = KitPalette.of(context);
    final text = Theme.of(context).textTheme;
    final photo = t.photo.isEmpty ? null : context.api.fileUrl(t.photo);
    final fallback = DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: heroFallbackColors(t),
          stops: const [0, 0.65, 1],
        ),
      ),
    );

    return Semantics(
      container: true,
      child: Stack(
        children: [
          Positioned.fill(
            child: photo == null
                ? fallback
                : Image.network(
                    photo,
                    fit: BoxFit.cover,
                    excludeFromSemantics: true,
                    frameBuilder: (context, child, frame, sync) => Stack(fit: StackFit.expand, children: [
                      fallback,
                      AnimatedOpacity(opacity: frame == null ? 0 : 1, duration: const Duration(milliseconds: 300), child: child),
                    ]),
                    errorBuilder: (_, _, _) => fallback,
                  ),
          ),
          const Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment(-1, -0.2),
                  end: Alignment(1, 0.2),
                  colors: [Color(0xB8000000), Color(0x73000000), Color(0x33000000)],
                  stops: [0, 0.55, 1],
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 48, 22, 52),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (demo)
                  Container(
                    margin: const EdgeInsets.only(bottom: 16),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: Colors.white.withValues(alpha: 0.3)),
                    ),
                    child: const Text('● Demo mode: sample data and a 10-minute test meeting',
                        style: TextStyle(color: Colors.white, fontSize: 13)),
                  ),
                Text(t.texts.title.toUpperCase(),
                    style: TextStyle(color: p.kicker, fontSize: 13, fontWeight: FontWeight.w700, letterSpacing: 1.6)),
                const SizedBox(height: 10),
                Semantics(
                  header: true,
                  child: Text(t.texts.text1, style: text.headlineLarge?.copyWith(color: Colors.white, fontSize: 34)),
                ),
                const SizedBox(height: 12),
                Text(t.texts.text2, style: text.bodyLarge?.copyWith(color: const Color(0xFFF1F5F9), fontSize: 18, height: 1.45)),
                const SizedBox(height: 24),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    FilledButton(onPressed: onCta, child: Text('${kit.fill(kit.copy.cta)} →')),
                    OutlinedButton(
                      onPressed: onHow,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        backgroundColor: Colors.transparent,
                        side: const BorderSide(color: Colors.white),
                      ),
                      child: const Text('How it works'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({super.key, required this.color, required this.child});

  final Color color;
  final Widget child;

  @override
  Widget build(BuildContext context) => ColoredBox(
        color: color,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 40, 20, 44),
          child: Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 720), child: child)),
        ),
      );
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text, {this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Semantics(
        header: true,
        child: Text(text, style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontSize: 26, color: color)),
      );
}

class _Lead extends StatelessWidget {
  const _Lead(this.text, {this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 22),
        child: Text(text, style: TextStyle(fontSize: 17, height: 1.45, color: color ?? KitPalette.of(context).muted)),
      );
}

class _FeatureCard extends StatelessWidget {
  const _FeatureCard({required this.icon, required this.title, required this.text, this.onBand = false});

  final String icon;
  final String title;
  final String text;
  final bool onBand;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return MergeSemantics(
      child: KitCard(
        color: onBand ? Colors.white.withValues(alpha: 0.06) : null,
        borderColor: onBand ? Colors.white.withValues(alpha: 0.14) : null,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: onBand ? Colors.white.withValues(alpha: 0.12) : p.iconTint,
                borderRadius: BorderRadius.circular(12),
              ),
              alignment: Alignment.center,
              child: FeatherIcon(icon, color: onBand ? Colors.white : p.link),
            ),
            const SizedBox(height: 14),
            Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 19, fontWeight: FontWeight.w700, color: onBand ? p.bandText : null)),
            const SizedBox(height: 6),
            Text(text, style: TextStyle(color: onBand ? p.bandMuted : p.muted, height: 1.45, fontSize: 15)),
          ],
        ),
      ),
    );
  }
}

class _StepCard extends StatelessWidget {
  const _StepCard({required this.number, required this.title, required this.text});

  final int number;
  final String title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return MergeSemantics(
      child: KitCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(color: p.primary, shape: BoxShape.circle),
              alignment: Alignment.center,
              child: Text('$number', style: TextStyle(color: p.onPrimary, fontWeight: FontWeight.w700)),
            ),
            const SizedBox(height: 12),
            Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 19, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            Text(text, style: TextStyle(color: p.muted, height: 1.45, fontSize: 15)),
          ],
        ),
      ),
    );
  }
}

class _Footer extends StatelessWidget {
  const _Footer({required this.appName, required this.demo, required this.whiteLabel});

  final String appName;
  final bool demo;

  /// White-label kits carry no Meet Hour credit.
  final bool whiteLabel;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final style = TextStyle(color: p.muted, fontSize: 14);
    return Container(
      decoration: BoxDecoration(border: Border(top: BorderSide(color: p.border))),
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('© ${DateTime.now().year} $appName${demo ? ' · Demo mode' : ''}', style: style),
          const SizedBox(height: 6),
          Text(whiteLabel ? 'Photo: Unsplash' : 'Video meetings by Meet Hour · Photo: Unsplash', style: style),
        ],
      ),
    );
  }
}

/// The banner's gradient when the photo is loading or cannot load: the theme's dark, primary and accent colours.
List<Color> heroFallbackColors(KitTheme t) {
  final tokens = tokensFor(t.colors).light;
  return [colorOf(t.colors.dark), colorOf(tokens.primary), colorOf(mix(t.colors.primary, t.colors.accent, 0.35))];
}
