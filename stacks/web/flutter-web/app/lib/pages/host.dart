// Host dashboard: sign in with the host code (the server keeps the host session in an httpOnly cookie), see who is
// waiting and admit them, start a session as host (moderator), add sessions (classes, webinars), orders (use cases that
// sell), Meeting settings, and webhooks, contacts and recordings from Meet Hour; Observe silently (quality review).
// ?tab=orders|settings|webhooks|contacts|recordings opens a tab directly. The overview refreshes every 5 seconds.
import 'dart:async';
import 'dart:ui' show SemanticsRole;

import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../kit/catalog.dart';
import '../platform/browser.dart' as browser;
import '../router.dart';
import '../theme.dart';
import '../widgets/frame.dart';
import '../widgets/ui.dart';
import 'host_settings.dart';

class HostPage extends StatefulWidget {
  const HostPage({super.key, this.tab, this.pollEvery = const Duration(seconds: 5)});

  /// ?tab=
  final String? tab;
  final Duration pollEvery;

  @override
  State<HostPage> createState() => _HostPageState();
}

class _HostPageState extends State<HostPage> {
  /// null while the first overview loads.
  bool? _signedIn;
  HostOverview? _data;
  String _error = '';
  String _note = '';
  String _tab = 'today';
  Timer? _timer;

  Map<String, String> _tabs(BuildContext context) {
    final kit = context.kit;
    return {
      'today': kit.fill(kit.copy.host['upcoming']),
      if (kit.sells) 'orders': kit.fill(kit.copy.shop['orders'] ?? 'Orders'),
      'settings': 'Meeting settings',
      'webhooks': 'Webhooks',
      'contacts': 'Contacts',
      'recordings': 'Recordings',
    };
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _tab = _tabs(context).containsKey(widget.tab) ? widget.tab! : 'today';
      _load();
    });
  }

  @override
  void didUpdateWidget(HostPage old) {
    super.didUpdateWidget(old);
    // Back / forward between ?tab= addresses.
    final tab = _tabs(context).containsKey(widget.tab) ? widget.tab! : 'today';
    if (old.tab != widget.tab && tab != _tab) setState(() => _tab = tab);
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final data = await context.api.overview();
      if (!mounted) return;
      setState(() {
        _data = data;
        _signedIn = true;
      });
      _timer ??= Timer.periodic(widget.pollEvery, (_) => _load());
    } on KitApiException catch (e) {
      if (!mounted) return;
      if (e.status == 401) {
        _timer?.cancel();
        _timer = null;
        setState(() => _signedIn = false);
      } else {
        setState(() => _error = e.message);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  /// Run a host action, then refresh the overview; errors show above the tabs.
  Future<void> _act(Future<void> Function() fn) async {
    setState(() => _error = '');
    try {
      await fn();
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e is KitApiException ? e.message : e.toString());
    }
  }

  void _select(String tab) {
    setState(() => _tab = tab);
    context.replaceLocation(tab == 'today' ? '/host' : '/host?tab=$tab');
  }

  void _signedOut() {
    _timer?.cancel();
    _timer = null;
    setState(() => _signedIn = false);
  }

  @override
  Widget build(BuildContext context) {
    final Widget body = switch (_signedIn) {
      null => _error.isNotEmpty ? KitAlert(_error, error: true) : const Loading(),
      false => _Login(
        onSignedIn: () {
          setState(() {
            _error = '';
            _note = '';
          });
          _load();
        },
      ),
      true => _dashboard(context),
    };
    return AppPage(child: body);
  }

  Widget _dashboard(BuildContext context) {
    final kit = context.kit;
    final data = _data!;
    final tabs = _tabs(context);
    final plan = kit.useCase.plan == 'webinar' ? kit.copy.plan['webinar'] : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 24),
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.end,
            spacing: 12,
            runSpacing: 12,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Heading(kit.fill(kit.copy.host['title']), level: 1, bottom: 0, style: KitText.h1(context)),
                  if (plan != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: KitBadge(plan, kind: BadgeKind.plan, key: const ValueKey('plan-badge')),
                    ),
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      data.mode == 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.',
                      style: KitText.muted(context),
                    ),
                  ),
                ],
              ),
              KitButton(
                'Sign out',
                kind: BtnKind.ghost,
                small: true,
                onPressed: () => _act(() async {
                  await context.api.hostLogout();
                  _signedOut();
                }),
              ),
            ],
          ),
        ),
        if (_error.isNotEmpty) KitAlert(_error, error: true),
        if (_note.isNotEmpty) KitAlert(_note),
        // .tabs
        Padding(
          padding: const EdgeInsets.only(bottom: 16),
          child: Semantics(
            role: SemanticsRole.tabBar,
            container: true,
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final MapEntry(key: t, value: label) in tabs.entries)
                  _TabButton(key: ValueKey('tab-$t'), label: label, selected: _tab == t, onTap: () => _select(t)),
              ],
            ),
          ),
        ),
        KeyedSubtree(
          key: ValueKey('panel-$_tab'),
          child: switch (_tab) {
            'orders' => _OrdersPanel(orders: data.orders),
            'settings' => MeetingSettingsPanel(onSignedOut: _signedOut),
            'webhooks' => _WebhooksPanel(
              events: data.events,
              onTest: () => _act(() async {
                await context.api.webhookTest();
                _note = 'Test webhook received and its signature checked.';
              }),
            ),
            'contacts' => _ListPanel(which: 'contacts', onError: (m) => setState(() => _error = m)),
            'recordings' => _ListPanel(which: 'recordings', onError: (m) => setState(() => _error = m)),
            _ => _TodayPanel(data: data, act: _act),
          },
        ),
      ],
    );
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({super.key, required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Semantics(
      role: SemanticsRole.tab,
      container: true,
      selected: selected,
      onTap: onTap,
      child: Material(
        color: selected ? p.primary : p.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: BorderSide(color: selected ? p.primary : p.border),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(10),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 40),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: Text(label, style: TextStyle(fontSize: 16, height: 1.4, color: selected ? p.onPrimary : p.text)),
            ),
          ),
        ),
      ),
    );
  }
}

// ---- Sign in ----------------------------------------------------------------------------------------------------

class _Login extends StatefulWidget {
  const _Login({required this.onSignedIn});

  final VoidCallback onSignedIn;

  @override
  State<_Login> createState() => _LoginState();
}

class _LoginState extends State<_Login> {
  late final _code = TextEditingController(text: context.kit.config.hostCodeHint ?? '');
  String _error = '';
  bool _busy = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _error = '';
      _busy = true;
    });
    try {
      await context.api.hostLogin(_code.text);
      widget.onSignedIn();
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e is KitApiException ? e.message : e.toString();
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final hint = kit.config.hostCodeHint;
    return Align(
      alignment: Alignment.centerLeft,
      child: KitCard(
        maxWidth: 440,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Heading(kit.fill(kit.copy.host['title']), level: 1, style: KitText.h1(context, size: 28)),
            RichPara([
              'Enter the host code (',
              const Code('HOST_ACCESS_CODE'),
              ' in ',
              const Code('.env'),
              ').',
              if (hint != null) ...[' In demo mode it is ', Code(hint), '.'],
            ]),
            if (_error.isNotEmpty) KitAlert(_error, error: true),
            KitField(
              label: 'Host code',
              child: KitInput(controller: _code, label: 'Host code', obscure: true, autofill: const [AutofillHints.password], onSubmitted: (_) => _submit()),
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: KitButton('Sign in', onPressed: _busy ? null : _submit, buttonKey: const ValueKey('sign-in')),
            ),
          ],
        ),
      ),
    );
  }
}

// ---- Today: waiting, upcoming, new session ----------------------------------------------------------------------

class _TodayPanel extends StatelessWidget {
  const _TodayPanel({required this.data, required this.act});

  final HostOverview data;
  final Future<void> Function(Future<void> Function()) act;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final u = kit.useCase;
    final copy = kit.copy.host;
    final tz = kit.timezone;
    final canAdd = kit.flow == KitFlow.group || kit.flow == KitFlow.webinar;
    final left = KitList(
      children: [
        if (u.admit || data.waiting.isNotEmpty)
          KitCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Heading(kit.fill(copy['waiting']), bottom: 0, style: KitText.h2(context)),
                      KitBadge('${data.waiting.length}', kind: BadgeKind.wait),
                    ],
                  ),
                ),
                if (data.waiting.isEmpty)
                  Text('Nobody is waiting.', style: KitText.muted(context))
                else
                  KitList(
                    children: [
                      for (final w in data.waiting)
                        ListRow(
                          key: ValueKey('waiting-${w.booking.id}'),
                          title: w.booking.name,
                          subtitle: '${w.session.title} · ${browser.formatWhen(w.session.startsAt, tz)}',
                          trailing: [
                            KitButton(
                              kit.fill(copy['admit']),
                              small: true,
                              onPressed: () => act(() => context.api.admit(w.booking.id)),
                              buttonKey: ValueKey('admit-${w.booking.id}'),
                            ),
                            KitButton(kit.fill(copy['join']), small: true, kind: BtnKind.ghost, onPressed: () => context.go('/host/session/${w.session.id}')),
                          ],
                        ),
                    ],
                  ),
              ],
            ),
          ),
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Heading(kit.fill(copy['upcoming']), style: KitText.h2(context)),
              if (data.upcoming.isEmpty)
                Text(kit.fill(copy['empty']), style: KitText.muted(context))
              else
                KitList(
                  children: [
                    for (final up in data.upcoming)
                      ListRow(
                        key: ValueKey('upcoming-${up.session.id}'),
                        title: up.session.title,
                        subtitle:
                            '${browser.formatWhen(up.session.startsAt, tz)} · ${up.session.durationMin} min · ${up.bookings.isEmpty ? 'No ${u.guestLabel.toLowerCase()}s yet' : up.bookings.map((b) => b.name + (b.needsPayment ? ' (${kit.fill(kit.copy.pay['unpaid'] ?? 'not paid')})' : '')).join(', ')}',
                        trailing: [
                          if (up.session.isLive) const KitBadge('Live', kind: BadgeKind.live),
                          if (data.mode == 'live' && up.session.hasMeeting) KitBadge(kit.fill(kit.copy.demo['scheduled'] ?? 'Scheduled on Meet Hour')),
                          KitButton(
                            kit.fill(copy['join']),
                            small: true,
                            onPressed: () => context.go('/host/session/${up.session.id}'),
                            buttonKey: ValueKey('join-${up.session.id}'),
                          ),
                          if (u.observer)
                            KitButton(
                              kit.fill(kit.copy.observer['button'] ?? 'Observe silently'),
                              small: true,
                              kind: BtnKind.ghost,
                              onPressed: () => context.go('/host/session/${up.session.id}?observe=1'),
                              buttonKey: ValueKey('observe-${up.session.id}'),
                            ),
                        ],
                      ),
                  ],
                ),
            ],
          ),
        ),
      ],
    );
    final right = canAdd
        ? _AddSession(act: act)
        : KitCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Heading('Share your booking page', style: KitText.h2(context)),
                Text.rich(
                  TextSpan(
                    style: KitText.muted(context),
                    children: [
                      TextSpan(text: '${u.guestLabel}s book on '),
                      const WidgetSpan(
                        alignment: PlaceholderAlignment.baseline,
                        baseline: TextBaseline.alphabetic,
                        child: KitLink(label: '/book', href: '/book', underline: true),
                      ),
                      TextSpan(text: '. You see them here as soon as they book${u.admit ? ' or check in' : ''}.'),
                    ],
                  ),
                ),
              ],
            ),
          );
    return TwoColumns(left: left, right: right);
  }
}

class _AddSession extends StatefulWidget {
  const _AddSession({required this.act});

  final Future<void> Function(Future<void> Function()) act;

  @override
  State<_AddSession> createState() => _AddSessionState();
}

class _AddSessionState extends State<_AddSession> {
  final _title = TextEditingController();
  final _starts = TextEditingController();
  late final _length = TextEditingController(text: '${context.kit.useCase.session.durationMin}');
  late final _seats = TextEditingController(text: '${context.kit.useCase.session.capacity}');

  @override
  void dispose() {
    for (final c in [_title, _starts, _length, _seats]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickTime() async {
    final now = DateTime.now();
    final day = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 365)), initialDate: now);
    if (day == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 10, minute: 0));
    if (time == null) return;
    final t = DateTime(day.year, day.month, day.day, time.hour, time.minute);
    _starts.text = '${t.year}-${_two(t.month)}-${_two(t.day)} ${_two(t.hour)}:${_two(t.minute)}';
  }

  static String _two(int v) => v.toString().padLeft(2, '0');

  Future<void> _submit() async {
    // "2027-01-05 10:00" in this browser's time zone, sent as UTC.
    final local = DateTime.tryParse(_starts.text.trim().replaceFirst(' ', 'T'));
    await widget.act(
      () => context.api.createSession(
        title: _title.text,
        startsAt: local == null ? '' : local.toUtc().toIso8601String(),
        durationMin: int.tryParse(_length.text) ?? 0,
        capacity: int.tryParse(_seats.text) ?? 0,
      ),
    );
    _title.clear();
    _starts.clear();
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final noun = kit.vars['noun'];
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading('New $noun', style: KitText.h2(context)),
          KitField(
            label: 'Title',
            child: KitInput(controller: _title, label: 'Title', maxLength: 120),
          ),
          KitField(
            label: 'Starts',
            child: Row(
              children: [
                Expanded(
                  child: KitInput(controller: _starts, label: 'Starts (YYYY-MM-DD HH:MM)', hint: 'YYYY-MM-DD HH:MM', keyboardType: TextInputType.datetime),
                ),
                const SizedBox(width: 8),
                KitButton('Pick', kind: BtnKind.ghost, onPressed: _pickTime),
              ],
            ),
          ),
          KitField(
            label: 'Length (minutes)',
            child: KitInput(controller: _length, label: 'Length (minutes)', keyboardType: TextInputType.number, digitsOnly: true, maxLength: 3),
          ),
          KitField(
            label: 'Seats',
            child: KitInput(controller: _seats, label: 'Seats', keyboardType: TextInputType.number, digitsOnly: true, maxLength: 5),
          ),
          Align(
            alignment: Alignment.centerLeft,
            child: KitButton('Add $noun', onPressed: _submit, buttonKey: const ValueKey('add-session')),
          ),
        ],
      ),
    );
  }
}

// ---- Orders (live shopping, fundraising) ------------------------------------------------------------------------

class _OrdersPanel extends StatelessWidget {
  const _OrdersPanel({required this.orders});

  final List<Order> orders;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final pay = kit.copy.pay;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading(kit.fill(kit.copy.shop['orders'] ?? 'Orders'), style: KitText.h2(context)),
          if (orders.isEmpty)
            Text(kit.fill(kit.copy.shop['empty'] ?? 'No orders yet.'), style: KitText.muted(context))
          else
            KitList(
              children: [
                for (final o in orders)
                  ListRow(
                    key: ValueKey('host-order-${o.id}'),
                    title: '${o.productName}${o.quantity > 1 ? ' × ${o.quantity}' : ''} · ${browser.formatMoney(o.amount, o.currency)}',
                    subtitle: '${o.buyerName} · ${o.buyerEmail} · ${browser.formatWhen(o.createdAt, kit.timezone)}',
                    trailing: [
                      KitBadge(
                        o.isPaid ? kit.fill(pay['paid'] ?? 'Paid') : kit.fill(pay['unpaid'] ?? 'Not paid yet'),
                        kind: o.isPaid ? BadgeKind.live : BadgeKind.wait,
                      ),
                    ],
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

// ---- Webhooks ---------------------------------------------------------------------------------------------------

class _WebhooksPanel extends StatelessWidget {
  const _WebhooksPanel({required this.events, required this.onTest});

  final List<WebhookEvent> events;
  final VoidCallback onTest;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 14,
            runSpacing: 14,
            children: [
              Heading('Webhook events', bottom: 0, style: KitText.h2(context)),
              KitButton('Send a test webhook', small: true, onPressed: onTest, buttonKey: const ValueKey('webhook-test')),
            ],
          ),
          const SizedBox(height: 10),
          const RichPara([
            'Point Meet Hour (Developers › Webhooks) at ',
            Code('/api/webhooks/meethour'),
            " on your public URL. Each event's signature is checked with ",
            Code('MEETHOUR_WEBHOOK_SECRET'),
            '.',
          ]),
          if (events.isEmpty)
            Text('No events yet.', style: KitText.muted(context))
          else
            KitList(
              children: [
                for (final e in events)
                  ListRow(
                    title: e.type,
                    titleStyle: KitText.body(context).merge(KitText.mono),
                    subtitle: e.meetingId.isEmpty ? '—' : e.meetingId,
                    trailing: [Text(browser.formatWhen(e.receivedAt, kit.timezone), style: KitText.muted(context))],
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

// ---- Contacts and recordings (from Meet Hour in live mode) ------------------------------------------------------

class _ListPanel extends StatefulWidget {
  const _ListPanel({required this.which, required this.onError});

  /// contacts | recordings
  final String which;
  final void Function(String message) onError;

  @override
  State<_ListPanel> createState() => _ListPanelState();
}

class _ListPanelState extends State<_ListPanel> {
  List<(String, String, String)>? _items;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final api = context.api;
      final items = widget.which == 'contacts'
          ? [for (final c in await api.contacts()) (c.name, c.email, '')]
          : [for (final r in await api.recordings()) (r.name, r.date, r.duration)];
      if (mounted) setState(() => _items = items);
    } catch (e) {
      widget.onError(e is KitApiException ? e.message : e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final items = _items;
    final recordings = widget.which == 'recordings';
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading(recordings ? 'Recordings' : 'Contacts', style: KitText.h2(context)),
          if (items == null)
            const Loading()
          else if (items.isEmpty)
            Text(
              recordings
                  ? (kit.isDemo
                        ? 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).'
                        : 'No recordings yet.')
                  : 'No contacts yet.',
              style: KitText.muted(context),
            )
          else
            KitList(
              children: [
                for (final (name, line, duration) in items)
                  ListRow(
                    title: name,
                    subtitle: line,
                    trailing: [if (duration.isNotEmpty) Text(duration, style: KitText.muted(context))],
                  ),
              ],
            ),
        ],
      ),
    );
  }
}
