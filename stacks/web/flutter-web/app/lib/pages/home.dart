// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// where the use case sells, the theme's two feature sections and "How it works".
import 'package:material_ui/material_ui.dart';

import '../app.dart';
import '../router.dart';
import '../theme.dart';
import '../widgets/ui.dart';
import 'shop.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key, this.section = ''});

  /// The part of the page the address points at (/#how).
  final String section;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  final _how = GlobalKey();

  @override
  void initState() {
    super.initState();
    _scroll();
  }

  @override
  void didUpdateWidget(HomePage old) {
    super.didUpdateWidget(old);
    if (old.section != widget.section) _scroll();
  }

  void _scroll() {
    if (widget.section != 'how') return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final target = _how.currentContext;
      if (target != null) Scrollable.ensureVisible(target, duration: const Duration(milliseconds: 250));
    });
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final t = kit.theme;
    final u = kit.useCase;
    final p = KitPalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const _Hero(),
        if (kit.sells) const _Section(child: ShopView()),
        _Section(
          color: p.surface,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _SectionTitle(t.texts.featuresTitle),
              _Lead(t.texts.featuresText),
              const SizedBox(height: 12),
              KitGrid(
                children: [
                  for (var i = 0; i < t.texts.features.length; i++)
                    _FeatureCard(icon: i < t.featureIcons.length ? t.featureIcons[i] : 'check', title: t.texts.features[i].$1, text: t.texts.features[i].$2),
                ],
              ),
            ],
          ),
        ),
        _Section(
          key: _how,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const _SectionTitle('How it works'),
              _Lead(u.summary),
              const SizedBox(height: 12),
              KitGrid(
                children: [
                  for (var i = 0; i < u.copy.steps.length; i++)
                    _StepCard(number: i + 1, title: kit.fill(u.copy.steps[i].$1), text: kit.fill(u.copy.steps[i].$2)),
                ],
              ),
            ],
          ),
        ),
        _Section(
          color: p.bandBg,
          child: DefaultTextStyle.merge(
            style: TextStyle(color: p.bandText),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionTitle(t.texts.videoTitle, color: p.bandText),
                _Lead(t.texts.videoText, color: p.bandMuted),
                const SizedBox(height: 12),
                KitGrid(
                  children: [
                    for (var i = 0; i < t.texts.videoFeatures.length; i++)
                      _FeatureCard(
                        icon: i < t.videoFeatureIcons.length ? t.videoFeatureIcons[i] : 'video',
                        title: t.texts.videoFeatures[i].$1,
                        text: t.texts.videoFeatures[i].$2,
                        onBand: true,
                      ),
                  ],
                ),
                const SizedBox(height: 32),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 14,
                  runSpacing: 14,
                  children: [
                    Text(t.summary, style: TextStyle(fontSize: 16, height: 1.55, color: p.bandText)),
                    KitButton(kit.fill(u.copy.cta), onPressed: () => context.go(kit.ctaPath)),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Hero extends StatelessWidget {
  const _Hero();

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final t = kit.theme;
    final p = KitPalette.of(context);
    final photo = t.photo.startsWith('http') ? t.photo : '/${t.photo.replaceFirst(RegExp(r'^/+'), '')}';
    final h1 = clampVw(context, 32, 5.2, 56);
    final lead = clampVw(context, 17, 2, 20);
    final pad = clampVw(context, 56, 10, 120);
    return Container(
      decoration: BoxDecoration(
        color: p.bandBg,
        image: DecorationImage(image: NetworkImage(Uri.base.resolve(photo).toString()), fit: BoxFit.cover, onError: (_, _) {}),
      ),
      child: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            // linear-gradient(100deg, rgba(0,0,0,.72) 0%, rgba(0,0,0,.45) 55%, rgba(0,0,0,.2) 100%)
            begin: Alignment(-1, -0.18),
            end: Alignment(1, 0.18),
            colors: [Color(0xB8000000), Color(0x73000000), Color(0x33000000)],
            stops: [0, 0.55, 1],
          ),
        ),
        padding: EdgeInsets.symmetric(vertical: pad),
        child: PageWrap(
          child: DefaultTextStyle.merge(
            style: const TextStyle(color: Colors.white),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (kit.isDemo)
                  Container(
                    margin: const EdgeInsets.only(bottom: 16),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: Colors.white.withValues(alpha: 0.3)),
                    ),
                    child: const Text(
                      '● Demo mode: sample data and a 10-minute test meeting',
                      style: TextStyle(fontSize: 13, color: Colors.white, height: 1.55),
                    ),
                  ),
                Text(
                  t.texts.title.toUpperCase(),
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, letterSpacing: 13 * 0.12, color: p.kicker, height: 1.55),
                ),
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: 15 * h1),
                  child: Heading(
                    t.texts.text1,
                    level: 1,
                    style: TextStyle(fontSize: h1, fontWeight: FontWeight.w700, height: 1.2, color: Colors.white),
                  ),
                ),
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: 36 * lead),
                  child: Text(
                    t.texts.text2,
                    style: TextStyle(fontSize: lead, height: 1.55, color: const Color(0xFFF1F5F9)),
                  ),
                ),
                const SizedBox(height: 24),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    KitButton('${kit.fill(kit.copy.cta)} →', onPressed: () => context.go(kit.ctaPath), buttonKey: const ValueKey('hero-cta')),
                    KitButton('How it works', kind: BtnKind.secondary, foreground: Colors.white, onPressed: () => context.go('/#how')),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// .section (.surface, .band)
class _Section extends StatelessWidget {
  const _Section({super.key, required this.child, this.color});

  final Widget child;
  final Color? color;

  @override
  Widget build(BuildContext context) => Container(
    color: color,
    padding: EdgeInsets.symmetric(vertical: clampVw(context, 48, 7, 88)),
    child: PageWrap(child: child),
  );
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text, {this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Heading(
    text,
    style: TextStyle(fontSize: clampVw(context, 26, 3.4, 36), fontWeight: FontWeight.w700, height: 1.2, color: color ?? KitPalette.of(context).text),
  );
}

/// .lead: 18 px, muted, 40em wide at most.
class _Lead extends StatelessWidget {
  const _Lead(this.text, {this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.centerLeft,
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 720),
      child: Para(text, style: TextStyle(fontSize: 18, height: 1.55, color: color ?? KitPalette.of(context).muted)),
    ),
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
    return KitCard(
      color: onBand ? Colors.white.withValues(alpha: 0.06) : null,
      borderColor: onBand ? Colors.white.withValues(alpha: 0.14) : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          IconTile(icon, onBand: onBand),
          Heading(title, level: 3, style: KitText.h3(context).copyWith(color: onBand ? p.bandText : null)),
          Para(text, style: TextStyle(fontSize: 16, height: 1.55, color: onBand ? p.bandMuted : p.muted)),
        ],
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
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 34,
            height: 34,
            margin: const EdgeInsets.only(bottom: 12),
            alignment: Alignment.center,
            decoration: BoxDecoration(color: p.primary, shape: BoxShape.circle),
            child: Text(
              '$number',
              style: TextStyle(color: p.onPrimary, fontWeight: FontWeight.w700),
            ),
          ),
          Heading(title, level: 3, style: KitText.h3(context)),
          Para(text, style: KitText.muted(context)),
        ],
      ),
    );
  }
}
