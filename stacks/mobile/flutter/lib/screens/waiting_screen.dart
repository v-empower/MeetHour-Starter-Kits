// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases
// with admit) or when the guest taps Join (the rest). Polls the kit API every 4 seconds, as the web page does. A paid
// booking that is not paid yet shows the payment step first (test payments: paid at once; Stripe: Checkout in the
// browser, then the booking is read again when the guest comes back to the app).
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/fill.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/payment_card.dart';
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
  bool _paying = false;
  bool _redirected = false;
  String _payError = '';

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
      if (kit.useCase.admit && d.booking.isLetIn && !d.booking.needsPayment) _go();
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

  Future<void> _pay() async {
    final services = context.services;
    final kit = context.kit;
    setState(() {
      _paying = true;
      _payError = '';
    });
    try {
      final r = await services.api.pay(widget.bookingId, widget.token);
      if (!mounted) return;
      final session = _data?.session;
      if (session != null) setState(() => _data = BookingView(booking: r.booking, session: session));
      final url = r.checkoutUrl;
      if (url != null && !r.booking.isPaid) {
        // Stripe Checkout in the browser; back in the app, the lifecycle refresh (and the poll) reads the booking again.
        final opened = await services.checkout.open(Uri.parse(url));
        if (!mounted) return;
        setState(() {
          _redirected = true;
          if (!opened) _payError = 'The payment page could not open: $url';
        });
      }
    } on KitApiException catch (e) {
      if (mounted) setState(() => _payError = e.message);
    } on KitUnreachable catch (e) {
      if (mounted) setState(() => _payError = "Can't reach the kit server at ${e.origin}.");
    } finally {
      if (mounted) setState(() => _paying = false);
    }
    if (mounted && kit.useCase.admit) await _refresh();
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
                if (data.booking.paymentStatus != 'none') ...[
                  PaymentCard(
                    booking: data.booking,
                    busy: _paying,
                    redirected: _redirected,
                    test: context.services.payments?.isTest ?? true,
                    label: context.services.payments?.label ?? kit.useCase.payment?.label ?? '',
                    onPay: _pay,
                    onRefresh: _refresh,
                  ),
                  if (_payError.isNotEmpty) ...[gapSmall, KitAlert(_payError, kind: AlertKind.error)],
                  gap,
                ],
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
    final unpaid = data.booking.needsPayment;
    final payFirst = Text(kit.fill(copy.pay['required']), style: TextStyle(color: p.muted, fontSize: 14));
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
        if (unpaid)
          payFirst
        else if (letIn)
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
        if (unpaid) payFirst else FilledButton(onPressed: _go, child: Text(kit.fill(copy.waiting['checkin'] ?? 'Join'))),
      ]);
    }
    // Demo mode schedules nothing ahead: the room is made at the first join (contract "Scheduling").
    if (context.services.serverConfig?.isDemo ?? false) {
      children.addAll([const SizedBox(height: 14), KitAlert(kit.fill(copy.demo['booked']), key: const ValueKey('demo-booked'))]);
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
