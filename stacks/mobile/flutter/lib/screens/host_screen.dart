// Host dashboard: sign in with the host code (kept in the phone's secure storage and sent as X-Host-Code), see who is
// waiting and admit them, start a session as host (moderator) or observe it silently (quality review), add sessions
// (classes, webinars), change the Meeting settings, and see orders (use cases that sell), webhooks, contacts and
// recordings. The same dashboard as the web kit's /host.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/catalog.dart';
import '../kit/fill.dart';
import '../kit/kit.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/feather.dart';
import '../widgets/problem_panel.dart';
import 'host_session_screen.dart';
import 'meeting_settings.dart';
import 'shop.dart';

class HostScreen extends StatefulWidget {
  const HostScreen({super.key});

  @override
  State<HostScreen> createState() => _HostScreenState();
}

class _HostScreenState extends State<HostScreen> {
  /// null while the saved code is read.
  bool? _signedIn;
  String _notice = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _restore());
  }

  Future<void> _restore() async {
    final services = context.services;
    final code = await services.host.code();
    if (!mounted) return;
    services.api.hostCode = code;
    setState(() => _signedIn = code != null && code.isNotEmpty);
  }

  Future<void> _signedInWith(String code) async {
    await context.services.host.save(code);
    if (mounted) setState(() => _signedIn = true);
  }

  Future<void> _signOut({String notice = ''}) async {
    final services = context.services;
    await services.host.clear();
    services.api.hostCode = null;
    unawaited(services.api.request('POST', '/api/kit/host/logout').then((_) {}, onError: (_) {}));
    if (mounted) {
      setState(() {
        _signedIn = false;
        _notice = notice;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return ServerGate(
      child: switch (_signedIn) {
        null => const LoadingView(),
        false => HostLogin(onSignedIn: _signedInWith, notice: _notice),
        true => HostDashboard(onSignOut: _signOut),
      },
    );
  }
}

class HostLogin extends StatefulWidget {
  const HostLogin({super.key, required this.onSignedIn, this.notice = ''});

  final Future<void> Function(String code) onSignedIn;
  final String notice;

  @override
  State<HostLogin> createState() => _HostLoginState();
}

class _HostLoginState extends State<HostLogin> {
  final _code = TextEditingController();
  String _error = '';
  bool _busy = false;
  bool _hinted = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final hint = context.services.serverConfig?.hostCodeHint;
    if (!_hinted && hint != null && _code.text.isEmpty) {
      _code.text = hint;
      _hinted = true;
    }
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final code = _code.text.trim();
    if (code.isEmpty) return setState(() => _error = 'Enter the host code.');
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await context.api.hostLogin(code);
      await widget.onSignedIn(code);
    } on KitApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } on KitUnreachable catch (e) {
      if (mounted) setState(() => _error = "Can't reach the kit server at ${e.origin}.");
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final hint = context.services.serverConfig?.hostCodeHint;
    return PageBody(
      children: [
        KitCard(
          child: AutofillGroup(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Semantics(header: true, child: Text(kit.fill(kit.copy.host['title']), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontSize: 28))),
                const SizedBox(height: 8),
                Text(
                  'Enter the host code (HOST_ACCESS_CODE in the kit\'s .env).${hint != null ? ' In demo mode it is "$hint".' : ''}',
                  style: TextStyle(color: p.muted, height: 1.4),
                ),
                const SizedBox(height: 16),
                if (widget.notice.isNotEmpty) ...[KitAlert(widget.notice), const SizedBox(height: 12)],
                if (_error.isNotEmpty) ...[KitAlert(_error, kind: AlertKind.error), const SizedBox(height: 12)],
                TextField(
                  controller: _code,
                  obscureText: true,
                  autocorrect: false,
                  enableSuggestions: false,
                  autofillHints: const [AutofillHints.password],
                  decoration: const InputDecoration(labelText: 'Host code'),
                  onSubmitted: (_) => _submit(),
                ),
                const SizedBox(height: 16),
                FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'Please wait…' : 'Sign in')),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

enum HostTab { today, orders, settings, webhooks, contacts, recordings }

/// The dashboard's tabs: Orders only when the use case sells products.
List<HostTab> hostTabsFor(Kit kit) => [for (final t in HostTab.values) if (t != HostTab.orders || kit.useCase.sellsProducts) t];

class HostDashboard extends StatefulWidget {
  const HostDashboard({super.key, required this.onSignOut, this.pollEvery = const Duration(seconds: 5)});

  final Future<void> Function({String notice}) onSignOut;
  final Duration pollEvery;

  @override
  State<HostDashboard> createState() => _HostDashboardState();
}

class _HostDashboardState extends State<HostDashboard> with TickerProviderStateMixin, WidgetsBindingObserver {
  List<HostTab> _tabList = const [];
  TabController? _controller;
  HostOverview? _data;
  Object? _loadError;
  String _error = '';
  String _note = '';
  Timer? _timer;
  bool _acting = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    _startPolling();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final tabs = hostTabsFor(context.kit);
    if (tabs.length != _tabList.length || _controller == null) {
      final current = _controller == null ? HostTab.today : _current;
      _controller?.dispose();
      _tabList = tabs;
      _controller = TabController(length: tabs.length, vsync: this, initialIndex: tabs.contains(current) ? tabs.indexOf(current) : 0);
    } else {
      _tabList = tabs;
    }
  }

  TabController get _tabs => _controller!;

  HostTab get _current => _tabList[_tabs.index.clamp(0, _tabList.length - 1)];

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _controller?.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _startPolling();
      _load();
    } else if (state == AppLifecycleState.paused) {
      _timer?.cancel();
    }
  }

  void _startPolling() {
    _timer?.cancel();
    _timer = Timer.periodic(widget.pollEvery, (_) {
      if (_controller != null && const {HostTab.today, HostTab.orders, HostTab.webhooks}.contains(_current)) _load();
    });
  }

  Future<void> _load() async {
    try {
      final d = await context.api.overview();
      if (!mounted) return;
      setState(() {
        _data = d;
        _loadError = null;
      });
    } on KitApiException catch (e) {
      if (e.isHostAuth) return _expired();
      if (mounted) setState(() => _loadError = e);
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  void _expired() {
    _timer?.cancel();
    widget.onSignOut(notice: 'The host code was not accepted any more. Please sign in again.');
  }

  Future<void> _act(Future<void> Function() fn) async {
    setState(() {
      _error = '';
      _acting = true;
    });
    try {
      await fn();
      await _load();
    } on KitApiException catch (e) {
      if (e.isHostAuth) return _expired();
      if (mounted) setState(() => _error = e.message);
    } on KitUnreachable catch (e) {
      if (mounted) setState(() => _error = "Can't reach the kit server at ${e.origin}.");
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _start(Session s, {bool observe = false}) async {
    final ok = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => HostSessionScreen(sessionId: s.id, title: s.title, observe: observe)));
    if (!mounted) return;
    if (ok == false) return _expired();
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final data = _data;
    final labels = {
      HostTab.today: kit.fill(kit.copy.host['upcoming'] ?? 'Upcoming'),
      HostTab.orders: kit.fill(kit.copy.shop['orders']),
      HostTab.settings: 'Meeting settings',
      HostTab.webhooks: 'Webhooks',
      HostTab.contacts: 'Contacts',
      HostTab.recordings: 'Recordings',
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 18, 10, 4),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Semantics(header: true, child: Text(kit.fill(kit.copy.host['title']), style: Theme.of(context).textTheme.headlineSmall)),
                    const SizedBox(height: 4),
                    Text(
                      data == null ? '' : data.mode == 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.',
                      style: TextStyle(color: p.muted, fontSize: 14),
                    ),
                    if (kit.useCase.plan == 'webinar' && (kit.copy.plan['webinar'] ?? '').isNotEmpty) ...[
                      const SizedBox(height: 8),
                      PlanBadge(kit.fill(kit.copy.plan['webinar'])),
                    ],
                  ],
                ),
              ),
              TextButton.icon(onPressed: () => widget.onSignOut(), icon: const FeatherIcon('log-out', size: 18), label: const Text('Sign out')),
            ],
          ),
        ),
        TabBar(
          controller: _tabs,
          isScrollable: true,
          tabs: [for (final t in _tabList) Tab(text: labels[t])],
        ),
        Expanded(
          child: TabBarView(
            controller: _tabs,
            children: [
              for (final t in _tabList)
                switch (t) {
                  HostTab.today => _todayTab(context),
                  HostTab.orders => _ordersTab(context),
                  HostTab.settings => MeetingSettingsView(onSignedOut: _expired),
                  HostTab.webhooks => _webhooksTab(context),
                  HostTab.contacts => _HostList(kind: HostTab.contacts, onSignedOut: _expired),
                  HostTab.recordings => _HostList(kind: HostTab.recordings, onSignedOut: _expired),
                },
            ],
          ),
        ),
      ],
    );
  }

  Widget _messages() => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error.isNotEmpty) ...[KitAlert(_error, kind: AlertKind.error), gapSmall],
          if (_note.isNotEmpty) ...[KitAlert(_note), gapSmall],
        ],
      );

  Widget _todayTab(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final data = _data;
    if (data == null) return _loadError != null ? PageBody(children: [ProblemPanel(error: _loadError!, onRetry: _load)]) : const LoadingView();
    final copy = kit.copy.host;
    final canAdd = kit.flow == KitFlow.group || kit.flow == KitFlow.webinar;
    return PageBody(
      onRefresh: _load,
      children: [
        _messages(),
        if (_loadError is KitUnreachable) ...[KitAlert("Can't reach the kit server at ${(_loadError as KitUnreachable).origin}. Still trying…", kind: AlertKind.error), gapSmall],
        if (kit.useCase.admit || data.waiting.isNotEmpty) ...[
          KitCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                CardTitle(kit.fill(copy['waiting'] ?? 'Waiting'), trailing: StatusBadge('${data.waiting.length}', kind: BadgeKind.wait)),
                if (data.waiting.isEmpty)
                  Text('Nobody is waiting.', style: TextStyle(color: p.muted))
                else
                  for (final w in data.waiting) ...[
                    KitRow(
                      title: w.booking.name,
                      subtitle: '${w.session.title} · ${formatTime(w.session.startsAt)}',
                      trailing: Wrap(spacing: 8, runSpacing: 8, children: [
                        FilledButton(
                          onPressed: _acting ? null : () => _act(() => context.api.admit(w.booking.id)),
                          style: FilledButton.styleFrom(minimumSize: const Size(44, 40)),
                          child: Text(kit.fill(copy['admit'] ?? 'Admit')),
                        ),
                        OutlinedButton(
                          onPressed: () => _start(w.session),
                          style: OutlinedButton.styleFrom(minimumSize: const Size(44, 40)),
                          child: Text(kit.fill(copy['join'] ?? 'Start')),
                        ),
                      ]),
                    ),
                    gapSmall,
                  ],
              ],
            ),
          ),
          gap,
        ],
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              CardTitle(kit.fill(copy['upcoming'] ?? 'Upcoming')),
              if (data.upcoming.isEmpty)
                Text(kit.fill(copy['empty'] ?? 'Nothing booked yet.'), style: TextStyle(color: p.muted))
              else
                for (final u in data.upcoming) ...[
                  KitRow(
                    title: u.session.title,
                    subtitle: '${formatTime(u.session.startsAt)} · ${u.session.durationMin} min · '
                        '${u.bookings.isEmpty ? 'No ${kit.useCase.guestLabel.toLowerCase()}s yet' : u.bookings.map((b) => _guest(kit, b)).join(', ')}',
                    trailing: Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                      if (u.session.isLive) const StatusBadge('Live', kind: BadgeKind.live),
                      // Live mode schedules the Meet Hour meeting at booking (demo mode makes it at the first join).
                      if (data.mode == 'live' && u.session.hasMeeting) StatusBadge(kit.fill(kit.copy.demo['scheduled']), key: ValueKey('scheduled-${u.session.id}')),
                      FilledButton(
                        onPressed: () => _start(u.session),
                        style: FilledButton.styleFrom(minimumSize: const Size(44, 40)),
                        child: Text(kit.fill(copy['join'] ?? 'Start')),
                      ),
                      if (kit.useCase.observer)
                        OutlinedButton.icon(
                          key: ValueKey('observe-${u.session.id}'),
                          onPressed: () => _start(u.session, observe: true),
                          style: OutlinedButton.styleFrom(minimumSize: const Size(44, 40)),
                          icon: const FeatherIcon('eye', size: 18),
                          label: Text(kit.fill(kit.copy.observer['button'])),
                        ),
                    ]),
                  ),
                  gapSmall,
                ],
              if (kit.useCase.observer) ...[
                const SizedBox(height: 4),
                Text(kit.fill(kit.copy.observer['hint']), style: TextStyle(color: p.muted, fontSize: 14)),
                if (data.mode == 'demo') ...[const SizedBox(height: 8), KitAlert(kit.fill(kit.copy.observer['visible']))],
              ],
            ],
          ),
        ),
        gap,
        if (canAdd)
          _NewSession(onAdd: (title, startsAt, minutes, seats) => _act(() async {
                await context.api.createSession(title: title, startsAt: startsAt, durationMin: minutes, capacity: seats);
                if (mounted) setState(() => _note = '${kit.fill('{noun}')} added.');
              }))
        else
          KitCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const CardTitle('Share your booking page'),
                Text(
                  '${kit.useCase.guestLabel}s book in this app or on the web kit\'s /book page. You see them here as soon as they book'
                  '${kit.useCase.admit ? ' or check in' : ''}.',
                  style: TextStyle(color: p.muted, height: 1.4),
                ),
              ],
            ),
          ),
      ],
    );
  }

  /// "Jordan Reyes (Paid)" for paid bookings.
  String _guest(Kit kit, Booking b) =>
      b.paymentStatus == 'none' ? b.name : '${b.name} (${kit.fill(b.isPaid ? kit.copy.pay['paid'] : kit.copy.pay['unpaid'])})';

  Widget _ordersTab(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final data = _data;
    if (data == null) return _loadError != null ? PageBody(children: [ProblemPanel(error: _loadError!, onRetry: _load)]) : const LoadingView();
    final shop = kit.copy.shop;
    final paid = data.orders.where((o) => o.isPaid).toList();
    final currency = data.orders.isEmpty ? 'USD' : data.orders.first.currency;
    final total = paid.where((o) => o.currency == currency).fold<int>(0, (sum, o) => sum + o.amount);
    return PageBody(
      onRefresh: _load,
      children: [
        _messages(),
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              CardTitle(kit.fill(shop['orders']), trailing: StatusBadge('${data.orders.length}')),
              if (data.orders.isEmpty)
                Text(kit.fill(shop['empty']), style: TextStyle(color: p.muted))
              else ...[
                Text('${kit.fill(kit.copy.pay['paid'])}: ${formatMoney(total, currency)} (${paid.length} of ${data.orders.length})',
                    style: TextStyle(color: p.muted, fontSize: 14)),
                const SizedBox(height: 12),
                for (final o in data.orders) ...[OrderRow(order: o, showBuyer: true), gapSmall],
              ],
              if (context.services.payments?.isTest ?? true) ...[
                const SizedBox(height: 6),
                Text(kit.fill(kit.copy.pay['test']), style: TextStyle(color: p.muted, fontSize: 13)),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _webhooksTab(BuildContext context) {
    final p = KitPalette.of(context);
    final data = _data;
    if (data == null) return const LoadingView();
    return PageBody(
      onRefresh: _load,
      children: [
        _messages(),
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const CardTitle('Webhook events'),
              Text(
                'Point Meet Hour (Developers › Webhooks) at /api/webhooks/meethour on your public URL. Each event\'s signature is '
                'checked with MEETHOUR_WEBHOOK_SECRET.',
                style: TextStyle(color: p.muted, height: 1.4),
              ),
              const SizedBox(height: 14),
              FilledButton.icon(
                onPressed: _acting
                    ? null
                    : () => _act(() async {
                          await context.api.webhookTest();
                          if (mounted) setState(() => _note = 'Test webhook received and its signature checked.');
                        }),
                icon: const FeatherIcon('send', size: 18),
                label: const Text('Send a test webhook'),
              ),
              const SizedBox(height: 16),
              if (data.events.isEmpty)
                Text('No events yet.', style: TextStyle(color: p.muted))
              else
                for (final e in data.events) ...[
                  KitRow(
                    title: e.type,
                    subtitle: e.meetingId.isEmpty ? '—' : e.meetingId,
                    trailing: Text(formatTime(e.receivedAt), style: TextStyle(color: p.muted, fontSize: 14)),
                  ),
                  gapSmall,
                ],
            ],
          ),
        ),
      ],
    );
  }
}

/// The Meet Hour plan the use case needs in live mode (webinar-plan use cases).
class PlanBadge extends StatelessWidget {
  const PlanBadge(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Container(
      key: const ValueKey('plan-badge'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(999), border: Border.all(color: p.border)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        FeatherIcon('award', size: 15, color: p.link),
        const SizedBox(width: 6),
        Flexible(child: Text(label, style: TextStyle(color: p.text, fontSize: 13, fontWeight: FontWeight.w600))),
      ]),
    );
  }
}

/// "New class" / "New webinar": title, start, length and seats.
class _NewSession extends StatefulWidget {
  const _NewSession({required this.onAdd});

  final Future<void> Function(String title, DateTime startsAt, int minutes, int seats) onAdd;

  @override
  State<_NewSession> createState() => _NewSessionState();
}

class _NewSessionState extends State<_NewSession> {
  final _form = GlobalKey<FormState>();
  final _title = TextEditingController();
  late final _minutes = TextEditingController(text: '${context.kit.useCase.session.durationMin}');
  late final _seats = TextEditingController(text: '${context.kit.useCase.session.capacity}');
  DateTime? _startsAt;

  @override
  void dispose() {
    _title.dispose();
    _minutes.dispose();
    _seats.dispose();
    super.dispose();
  }

  Future<void> _pickStart() async {
    final now = DateTime.now();
    final day = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 365)), initialDate: _startsAt ?? now);
    if (day == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_startsAt ?? now.add(const Duration(hours: 1))));
    if (time == null) return;
    setState(() => _startsAt = DateTime(day.year, day.month, day.day, time.hour, time.minute));
  }

  Future<void> _add() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    if (_startsAt == null) return _pickStart();
    await widget.onAdd(_title.text.trim(), _startsAt!, int.tryParse(_minutes.text) ?? 30, int.tryParse(_seats.text) ?? 1);
    if (!mounted) return;
    _title.clear();
    setState(() => _startsAt = null);
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final noun = kit.vars['noun'];
    return KitCard(
      child: Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CardTitle('New $noun'),
            TextFormField(
              controller: _title,
              maxLength: 120,
              decoration: const InputDecoration(labelText: 'Title'),
              validator: (v) => (v ?? '').trim().isEmpty ? 'Enter a title.' : null,
            ),
            const SizedBox(height: 6),
            OutlinedButton.icon(
              onPressed: _pickStart,
              icon: const FeatherIcon('calendar', size: 18),
              label: Text(_startsAt == null ? 'Starts: pick a date and time' : 'Starts ${formatTime(_startsAt!)}'),
            ),
            const SizedBox(height: 14),
            Row(children: [
              Expanded(
                child: TextFormField(
                  controller: _minutes,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Length (minutes)'),
                  validator: (v) => (int.tryParse(v ?? '') ?? 0) < 5 ? '5 to 480' : null,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextFormField(
                  controller: _seats,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Seats'),
                  validator: (v) => (int.tryParse(v ?? '') ?? 0) < 1 ? 'At least 1' : null,
                ),
              ),
            ]),
            const SizedBox(height: 16),
            FilledButton(onPressed: _add, child: Text('Add $noun')),
            const SizedBox(height: 6),
            Text('Times in your time zone (${localZoneLabel()}).', style: TextStyle(color: p.muted, fontSize: 13)),
          ],
        ),
      ),
    );
  }
}

/// Contacts or recordings from Meet Hour (sample contacts and no recordings in demo mode).
class _HostList extends StatefulWidget {
  const _HostList({required this.kind, required this.onSignedOut});

  final HostTab kind;
  final VoidCallback onSignedOut;

  @override
  State<_HostList> createState() => _HostListState();
}

class _HostListState extends State<_HostList> with AutomaticKeepAliveClientMixin {
  List<(String, String, String)>? _rows;
  Object? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = context.api;
    setState(() => _error = null);
    try {
      final rows = widget.kind == HostTab.contacts
          ? [for (final c in await api.contacts()) (c.name, c.email, '')]
          : [for (final r in await api.recordings()) (r.name, r.date, r.duration)];
      if (mounted) setState(() => _rows = rows);
    } on KitApiException catch (e) {
      if (e.isHostAuth) return widget.onSignedOut();
      if (mounted) setState(() => _error = e);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final p = KitPalette.of(context);
    final live = context.services.serverConfig?.isDemo == false;
    final contacts = widget.kind == HostTab.contacts;
    final rows = _rows;
    if (_error != null) return PageBody(children: [ProblemPanel(error: _error!, onRetry: _load)]);
    if (rows == null) return const LoadingView();
    return PageBody(
      onRefresh: _load,
      children: [
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              CardTitle(contacts ? 'Contacts' : 'Recordings'),
              if (rows.isEmpty)
                Text(
                  contacts
                      ? 'No contacts yet.'
                      : live
                          ? 'No recordings yet.'
                          : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).',
                  style: TextStyle(color: p.muted, height: 1.4),
                )
              else
                for (final (name, detail, extra) in rows) ...[
                  KitRow(title: name, subtitle: detail, trailing: extra.isEmpty ? null : Text(extra, style: TextStyle(color: p.muted))),
                  gapSmall,
                ],
            ],
          ),
        ),
      ],
    );
  }
}
