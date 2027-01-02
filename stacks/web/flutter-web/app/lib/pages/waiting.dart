// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest); a paid booking pays first (the payment step: test payments mark it paid
// at once, Stripe Checkout brings the guest back here). Checks again every 4 seconds.
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../platform/browser.dart' as browser;
import '../router.dart';
import '../theme.dart';
import '../widgets/ui.dart';
import 'book.dart';

class WaitingPage extends StatefulWidget {
  const WaitingPage({super.key, required this.id, this.token, this.pollEvery = const Duration(seconds: 4)});

  final String id;

  /// ?t= from the link (else the token this browser kept).
  final String? token;
  final Duration pollEvery;

  @override
  State<WaitingPage> createState() => _WaitingPageState();
}

class _WaitingPageState extends State<WaitingPage> {
  late final String _token = bookingToken(widget.id, widget.token);
  BookingView? _data;
  String _error = '';
  bool _paying = false;
  String _payError = '';
  bool _leaving = false;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _refresh();
      _timer = Timer.periodic(widget.pollEvery, (_) => _refresh());
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _go() {
    _leaving = true;
    _timer?.cancel();
    context.go('/visit/${widget.id}?t=${Uri.encodeQueryComponent(_token)}');
  }

  Future<void> _refresh() async {
    if (_leaving || !mounted) return;
    final admit = context.kit.useCase.admit;
    try {
      final data = await context.api.booking(widget.id, _token);
      if (!mounted) return;
      setState(() {
        _data = data;
        _error = '';
      });
      if (admit && !data.booking.needsPayment && data.booking.isLetIn) _go();
    } catch (e) {
      if (mounted) setState(() => _error = e is KitApiException ? e.message : e.toString());
    }
  }

  Future<void> _checkin() async {
    try {
      await context.api.checkin(widget.id, _token);
    } catch (e) {
      if (mounted) setState(() => _error = e is KitApiException ? e.message : e.toString());
    }
    await _refresh();
  }

  /// Test payments mark the booking paid at once; with Stripe the guest goes to Stripe Checkout and comes back here.
  Future<void> _pay() async {
    setState(() {
      _paying = true;
      _payError = '';
    });
    try {
      final r = await context.api.pay(widget.id, _token, returnUrl: browser.currentUrl());
      if (r.checkoutUrl != null) {
        _leaving = true;
        return browser.goToUrl(r.checkoutUrl!);
      }
      if (mounted) setState(() => _paying = false);
      await _refresh();
    } catch (e) {
      if (mounted) {
        setState(() {
          _payError = e is KitApiException ? e.message : e.toString();
          _paying = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final data = _data;
    Widget body;
    if (data == null) {
      body = _error.isNotEmpty ? KitAlert(_error, error: true) : const Loading();
    } else {
      final copy = kit.copy;
      final waiting = copy.waiting;
      String f(String? s) => kit.fill(s, {'time': browser.formatWhen(data.session.startsAt, kit.timezone), 'title': data.session.title});
      final b = data.booking;
      final isWaiting = b.isWaiting;
      final unpaid = b.needsPayment;
      final title = TextStyle(fontSize: 30, fontWeight: FontWeight.w700, height: 1.2, color: KitPalette.of(context).text);
      final status = <Widget>[
        if (unpaid && kit.payments != null) ...[
          Heading(f(copy.book['done']), level: 1, style: title),
          _payment(context, b),
        ] else if (kit.useCase.admit) ...[
          Heading(f(waiting['title']), level: 1, style: title),
          if (isWaiting) const Align(alignment: Alignment.centerLeft, child: Pulse()),
          Para(isWaiting ? f(waiting['text']) : f(copy.book['doneText']), style: KitText.muted(context)),
          Align(
            alignment: Alignment.centerLeft,
            child: isWaiting
                ? KitBadge(f(waiting['title']), kind: BadgeKind.wait)
                : KitButton(f(waiting['checkin']), onPressed: _checkin, buttonKey: const ValueKey('checkin')),
          ),
        ] else ...[
          Heading(f(copy.book['done']), level: 1, style: title),
          Para(f(copy.book['doneText']), style: KitText.muted(context)),
          Align(
            alignment: Alignment.centerLeft,
            child: KitButton(f(waiting['checkin']), onPressed: _go, buttonKey: const ValueKey('checkin')),
          ),
        ],
      ];
      final demoNote = kit.isDemo ? kit.copy.demo['booked'] : null;
      body = TwoColumns(
        left: KitCard(
          child: Semantics(
            liveRegion: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ...status,
                if (demoNote != null && demoNote.isNotEmpty) SideNote(demoNote, top: 16),
                if (_error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 14), child: KitAlert(_error, error: true, bottom: 0)),
              ],
            ),
          ),
        ),
        right: KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Heading(data.session.title, style: KitText.h2(context)),
              KeyValues([
                ('When', Text(browser.formatWhen(data.session.startsAt, kit.timezone))),
                ('Length', Text('${data.session.durationMin} min')),
                ('Name', Text(b.name)),
                if (b.paymentStatus != 'none')
                  (
                    f(copy.pay['title']),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: KitBadge(unpaid ? f(copy.pay['unpaid']) : f(copy.pay['paid']), kind: unpaid ? BadgeKind.wait : BadgeKind.live),
                    ),
                  ),
              ]),
              if (copy.tips.isNotEmpty) ...[const SizedBox(height: 16), Tips(copy.tips)],
              Text('Keep this link to come back: it is your private ${kit.vars['noun']} link.', style: KitText.muted(context, size: 14)),
            ],
          ),
        ),
      );
    }
    return AppPage(child: body);
  }

  Widget _payment(BuildContext context, Booking b) {
    final kit = context.kit;
    final pay = kit.copy.pay;
    final payments = kit.payments!;
    final p = KitPalette.of(context);
    final amount = browser.formatMoney(b.amount == 0 ? payments.price : b.amount, b.currency.isEmpty ? payments.currency : b.currency);
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            margin: const EdgeInsets.only(bottom: 14),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.border),
            ),
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.end,
              spacing: 16,
              runSpacing: 6,
              children: [
                Text(kit.fill(pay['title']), style: KitText.muted(context)),
                Text(
                  amount,
                  key: const ValueKey('pay-amount'),
                  style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, color: p.text, height: 1.2),
                ),
              ],
            ),
          ),
          Para(kit.fill(pay['required']), style: KitText.muted(context), bottom: 14),
          Align(
            alignment: Alignment.centerLeft,
            child: KitButton(
              _paying && !payments.isTest ? kit.fill(pay['redirect']) : kit.fill(pay['button'], {'amount': amount}),
              onPressed: _paying ? null : _pay,
              buttonKey: const ValueKey('pay-button'),
            ),
          ),
          if (payments.isTest) SideNote(kit.fill(pay['test'])),
          if (_payError.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: KitAlert(_payError, error: true, bottom: 0)),
        ],
      ),
    );
  }
}
