// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). Sends the
// booking, keeps its private token in this browser and opens the waiting room.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../kit/catalog.dart';
import '../kit/fill.dart';
import '../platform/browser.dart' as browser;
import '../router.dart';
import '../theme.dart';
import '../widgets/ui.dart';

/// Keep a booking's private token in this browser (the waiting room and the meeting read it back).
void rememberBooking(String id, String token) => browser.writeSetting('kit-booking-$id', token);

/// The guest's private booking token: from the link (?t=), else the one this browser kept.
String bookingToken(String id, String? fromUrl) {
  if (fromUrl != null && fromUrl.isNotEmpty) {
    rememberBooking(id, fromUrl);
    return fromUrl;
  }
  return browser.readSetting('kit-booking-$id') ?? '';
}

class BookPage extends StatefulWidget {
  const BookPage({super.key});

  @override
  State<BookPage> createState() => _BookPageState();
}

class _BookPageState extends State<BookPage> {
  final _days = nextWeekdays(7);
  late String _day = ymd(_days.first);
  String _pick = '';
  List<Slot>? _slots;
  List<Session>? _sessions;
  int _seq = 0;
  String _error = '';
  bool _busy = false;
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _notes = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final flow = context.kit.flow;
      if (flow == KitFlow.oneToOne) _loadSlots();
      if (flow == KitFlow.group || flow == KitFlow.webinar) _loadSessions();
    });
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _loadSlots() async {
    final mine = ++_seq;
    setState(() => _slots = null);
    try {
      final r = await context.api.slots(_day);
      if (mounted && mine == _seq) setState(() => _slots = r.slots);
    } catch (e) {
      if (mounted && mine == _seq) setState(() => _error = e.toString());
    }
  }

  Future<void> _loadSessions() async {
    try {
      final sessions = await context.api.sessions();
      if (!mounted) return;
      setState(() {
        _sessions = sessions;
        _pick = sessions.where((s) => s.seatsLeft > 0).firstOrNull?.id ?? '';
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _submit() async {
    if (_busy) return;
    final kit = context.kit;
    final flow = kit.flow;
    setState(() => _error = '');
    if (flow != KitFlow.queue && _pick.isEmpty) {
      setState(() => _error = flow == KitFlow.oneToOne ? 'Please pick a time.' : 'Please pick a session.');
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await context.api.createBooking(
        name: _name.text,
        email: _email.text,
        notes: _notes.text,
        startsAt: flow == KitFlow.oneToOne ? _pick : null,
        sessionId: flow == KitFlow.group || flow == KitFlow.webinar ? _pick : null,
      );
      rememberBooking(r.booking.id, r.guestToken);
      if (mounted) context.go('/visit/${r.booking.id}/waiting?t=${Uri.encodeQueryComponent(r.guestToken)}');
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
    final copy = kit.copy.book;
    final flow = kit.flow;
    final picker = flow != KitFlow.queue;
    final details = _details(context);
    return AppPage(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Heading(kit.bookTitle, level: 1, bottom: 0, style: KitText.h1(context)),
                const SizedBox(height: 8),
                Text(kit.fill(copy['intro'] ?? ''), style: KitText.muted(context)),
              ],
            ),
          ),
          if (picker)
            TwoColumns(left: flow == KitFlow.oneToOne ? _slotsCard(context) : _sessionsCard(context), right: details)
          else
            Align(
              alignment: Alignment.centerLeft,
              child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 560), child: details),
            ),
        ],
      ),
    );
  }

  Widget _slotsCard(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final slots = _slots;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading(kit.fill(kit.copy.book['slots'] ?? ''), style: KitText.h2(context)),
          // .days: a row that scrolls sideways.
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  for (final d in _days) ...[
                    if (d != _days.first) const SizedBox(width: 8),
                    _PressButton(
                      key: ValueKey('day-${ymd(d)}'),
                      pressed: _day == ymd(d),
                      minWidth: 76,
                      padding: const EdgeInsets.all(10),
                      radius: 12,
                      onTap: () {
                        setState(() {
                          _day = ymd(d);
                          _pick = '';
                        });
                        _loadSlots();
                      },
                      builder: (fg) {
                        final (weekday, date) = browser.formatDay(d);
                        return Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(weekday, style: TextStyle(fontSize: 13, color: fg.withValues(alpha: 0.8), height: 1.4)),
                            Text(date, style: TextStyle(fontSize: 16, color: fg, height: 1.4)),
                          ],
                        );
                      },
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (slots == null)
            const Loading()
          else if (slots.isEmpty)
            Text(kit.fill(kit.copy.book['noSlots']), style: KitText.muted(context))
          else
            // .slots: repeat(auto-fill, minmax(96px, 1fr)), 8 px apart.
            LayoutBuilder(
              builder: (context, c) {
                final cols = ((c.maxWidth + 8) / (96 + 8)).floor().clamp(1, 99);
                final w = (c.maxWidth - 8 * (cols - 1)) / cols;
                return Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final s in slots)
                      SizedBox(
                        width: w,
                        child: _PressButton(
                          key: ValueKey('slot-${s.startsAtRaw}'),
                          pressed: _pick == s.startsAtRaw,
                          enabled: s.available,
                          minHeight: 44,
                          radius: 10,
                          onTap: () => setState(() => _pick = s.startsAtRaw),
                          builder: (fg) => Text(
                            browser.formatClock(s.startsAt, kit.timezone),
                            style: TextStyle(fontSize: 16, color: fg, decoration: s.available ? null : TextDecoration.lineThrough, decorationColor: fg),
                          ),
                        ),
                      ),
                  ],
                );
              },
            ),
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text('Times in ${kit.timezone}.', style: TextStyle(fontSize: 14, color: p.muted)),
          ),
        ],
      ),
    );
  }

  Widget _sessionsCard(BuildContext context) {
    final kit = context.kit;
    final copy = kit.copy.book;
    final sessions = _sessions;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading(kit.fill(kit.vars['nounPlural'] as String), style: KitText.h2(context)),
          if (sessions == null)
            const Loading()
          else if (sessions.isEmpty)
            Text('Nothing scheduled yet.', style: KitText.muted(context))
          else
            KitList(
              children: [
                for (final s in sessions)
                  ListRow(
                    key: ValueKey('session-${s.id}'),
                    title: s.title,
                    subtitle: '${browser.formatWhen(s.startsAt, kit.timezone)} · ${s.durationMin} min',
                    selected: _pick == s.id,
                    enabled: s.seatsLeft > 0,
                    onTap: () => setState(() => _pick = s.id),
                    trailing: [
                      KitBadge(s.seatsLeft > 0 ? kit.fill(copy['seats'] ?? '{count} seats left', {'count': s.seatsLeft}) : kit.fill(copy['full'] ?? 'Full')),
                    ],
                  ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _details(BuildContext context) {
    final kit = context.kit;
    final copy = kit.copy.book;
    return KitCard(
      child: AutofillGroup(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_error.isNotEmpty) KitAlert(_error, error: true),
            KitField(
              label: kit.fill(copy['name'] ?? 'Your name'),
              child: KitInput(controller: _name, label: kit.fill(copy['name'] ?? 'Your name'), maxLength: 60, autofill: const [AutofillHints.name]),
            ),
            KitField(
              label: kit.fill(copy['email'] ?? 'E-mail'),
              child: KitInput(
                controller: _email,
                label: kit.fill(copy['email'] ?? 'E-mail'),
                keyboardType: TextInputType.emailAddress,
                autofill: const [AutofillHints.email],
                onSubmitted: (_) => _submit(),
              ),
            ),
            if ((copy['notes'] ?? '').isNotEmpty)
              KitField(
                label: kit.fill(copy['notes']),
                child: KitInput(controller: _notes, label: kit.fill(copy['notes']), lines: 3, maxLength: 500),
              ),
            KitButton(
              _busy ? 'Please wait…' : kit.fill(copy['submit'] ?? 'Book'),
              onPressed: _busy ? null : _submit,
              expand: true,
              buttonKey: const ValueKey('book-submit'),
            ),
          ],
        ),
      ),
    );
  }
}

/// .day / .slot: a button that stays pressed (the primary colour) while it is the pick.
class _PressButton extends StatelessWidget {
  const _PressButton({
    super.key,
    required this.pressed,
    required this.onTap,
    required this.builder,
    this.enabled = true,
    this.minWidth = 0,
    this.minHeight = 0,
    this.padding = EdgeInsets.zero,
    this.radius = 10,
  });

  final bool pressed;
  final bool enabled;
  final VoidCallback onTap;
  final Widget Function(Color foreground) builder;
  final double minWidth;
  final double minHeight;
  final EdgeInsets padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final fg = pressed ? p.onPrimary : p.text;
    return Semantics(
      button: true,
      toggled: pressed,
      enabled: enabled,
      child: Opacity(
        opacity: enabled ? 1 : 0.4,
        child: Material(
          color: pressed ? p.primary : p.card,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(radius),
            side: BorderSide(color: pressed ? p.primary : p.border),
          ),
          child: InkWell(
            onTap: enabled ? onTap : null,
            mouseCursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.forbidden,
            borderRadius: BorderRadius.circular(radius),
            child: ConstrainedBox(
              constraints: BoxConstraints(minWidth: minWidth, minHeight: minHeight),
              child: Padding(
                padding: padding,
                child: Center(widthFactor: 1, heightFactor: 1, child: ownNode(builder(fg))),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
