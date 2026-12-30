// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases
// with admit) or when the guest taps Join (the rest). Polls the kit API every 4 seconds, as the web page does.
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/fill.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/problem_panel.dart';
import 'visit_screen.dart';

class WaitingScreen extends StatefulWidget {
  const WaitingScreen({super.key, required this.bookingId, required this.token, this.pollEvery = const Duration(seconds: 4)});

  final String bookingId;
  final String token;
  final Duration pollEvery;

  @override
  State<WaitingScreen> createState() => _WaitingScreenState();
}

class _WaitingScreenState extends State<WaitingScreen> with WidgetsBindingObserver {
  BookingView? _data;
  Object? _error;
  Timer? _timer;
  bool _leaving = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _refresh());
    _timer = Timer.periodic(widget.pollEvery, (_) => _refresh());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // No polling in the background; check at once when the guest comes back.
    if (state == AppLifecycleState.resumed) {
      _timer?.cancel();
      _timer = Timer.periodic(widget.pollEvery, (_) => _refresh());
      _refresh();
    } else if (state == AppLifecycleState.paused) {
      _timer?.cancel();
    }
  }

  Future<void> _refresh() async {
    if (!mounted || _leaving) return;
    final kit = context.kit;
    try {
      final d = await context.api.booking(widget.bookingId, widget.token);
      if (!mounted) return;
      setState(() {
        _data = d;
        _error = null;
      });
      if (kit.useCase.admit && d.booking.isLetIn) _go();
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _checkin() async {
    setState(() => _busy = true);
    try {
      await context.api.checkin(widget.bookingId, widget.token);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
    if (mounted) setState(() => _busy = false);
    await _refresh();
  }

  void _go() {
    if (_leaving || !mounted) return;
    _leaving = true;
    _timer?.cancel();
    Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
      builder: (_) => VisitScreen(bookingId: widget.bookingId, token: widget.token),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final copy = kit.copy;
    final data = _data;
    final admit = kit.useCase.admit;
    return Scaffold(
      appBar: AppBar(title: Text(admit ? kit.fill(copy.waiting['title']) : kit.fill(copy.book['done']))),
      body: data == null
          ? (_error != null
              ? PageBody(children: [ProblemPanel(error: _error!, onRetry: _refresh, onHome: () => Navigator.of(context).popUntil((r) => r.isFirst))])
              : const LoadingView())
          : PageBody(
              onRefresh: _refresh,
              children: [
                _statusCard(context, data),
                gap,
                _detailsCard(context, data),
              ],
            ),
    );
  }

  Widget _statusCard(BuildContext context, BookingView data) {
    final kit = context.kit;
    final copy = kit.copy;
    final p = KitPalette.of(context);
    final text = Theme.of(context).textTheme;
    final vars = {'time': formatTime(data.session.startsAt), 'title': data.session.title};
    final waiting = data.booking.isWaiting;
    final letIn = data.booking.isLetIn;
    final error = _error;
    final errorText = error is KitApiException
        ? error.message
        : error is KitUnreachable
            ? "Can't reach the kit server at ${error.origin}. Still trying…"
            : null;

    final children = <Widget>[];
    if (kit.useCase.admit) {
      children.addAll([
        Semantics(header: true, child: Text(kit.fill(copy.waiting['title']), style: text.headlineSmall?.copyWith(fontSize: 28))),
        const SizedBox(height: 12),
        if (waiting) const Center(child: _Pulse()),
        Text(
          letIn ? kit.fill(copy.waiting['admitted'] ?? "You're in. Joining now…") : waiting ? kit.fill(copy.waiting['text']) : kit.fill(copy.book['doneText'], vars),
          style: TextStyle(color: p.muted, fontSize: 16, height: 1.45),
        ),
        const SizedBox(height: 16),
        if (letIn)
          FilledButton(onPressed: _go, child: Text(kit.fill(copy.visit['title'] ?? 'Join')))
        else if (!waiting)
          FilledButton(onPressed: _busy ? null : _checkin, child: Text(kit.fill(copy.waiting['checkin'] ?? "I'm here")))
        else
          Align(alignment: Alignment.centerLeft, child: StatusBadge(kit.fill(copy.waiting['title']), kind: BadgeKind.wait)),
      ]);
    } else {
      children.addAll([
        Semantics(header: true, child: Text(kit.fill(copy.book['done']), style: text.headlineSmall?.copyWith(fontSize: 28))),
        const SizedBox(height: 10),
        Text(kit.fill(copy.book['doneText'], vars), style: TextStyle(color: p.muted, fontSize: 16, height: 1.45)),
        const SizedBox(height: 16),
        FilledButton(onPressed: _go, child: Text(kit.fill(copy.waiting['checkin'] ?? 'Join'))),
      ]);
    }
    if (errorText != null) children.addAll([const SizedBox(height: 14), KitAlert(errorText, kind: AlertKind.error)]);
    return Semantics(
      liveRegion: true,
      child: KitCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)),
    );
  }

  Widget _detailsCard(BuildContext context, BookingView data) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CardTitle(data.session.title),
          KeyValues([
            ('When', formatTime(data.session.startsAt)),
            ('Length', '${data.session.durationMin} min'),
            ('Name', data.booking.name),
          ]),
          if (kit.copy.tips.isNotEmpty) ...[
            const SizedBox(height: 12),
            for (final tip in kit.copy.tips)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('•  ', style: TextStyle(color: p.muted)),
                  Expanded(child: Text(tip, style: TextStyle(color: p.muted, height: 1.4))),
                ]),
              ),
          ],
          const SizedBox(height: 10),
          Text('Your ${kit.vars['noun']} is saved on this phone: come back to it from Home.', style: TextStyle(color: p.muted, fontSize: 14)),
        ],
      ),
    );
  }
}

/// The waiting room's pulsing dot (still when the phone asks for less motion).
class _Pulse extends StatefulWidget {
  const _Pulse();

  @override
  State<_Pulse> createState() => _PulseState();
}

class _PulseState extends State<_Pulse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 800));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.of(context).disableAnimations) {
      _c.stop();
      _c.value = 1;
    } else if (!_c.isAnimating) {
      _c.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return ExcludeSemantics(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(0, 8, 0, 20),
        child: AnimatedBuilder(
          animation: _c,
          builder: (_, _) => Transform.scale(
            scale: 0.9 + 0.1 * _c.value,
            child: Opacity(
              opacity: 0.55 + 0.4 * _c.value,
              child: Container(width: 64, height: 64, decoration: BoxDecoration(color: p.primary, shape: BoxShape.circle)),
            ),
          ),
        ),
      ),
    );
  }
}
