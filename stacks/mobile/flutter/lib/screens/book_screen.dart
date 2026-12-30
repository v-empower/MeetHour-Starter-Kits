// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). The same
// form and texts as the web kit's /book page.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/catalog.dart';
import '../kit/fill.dart';
import '../storage/kit_store.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/feather.dart';
import '../widgets/problem_panel.dart';
import 'waiting_screen.dart';

final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

class BookScreen extends StatefulWidget {
  const BookScreen({super.key, this.days});

  /// The days offered (the next seven weekdays); tests pass fixed days.
  final List<DateTime>? days;

  @override
  State<BookScreen> createState() => _BookScreenState();
}

class _BookScreenState extends State<BookScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _emailField = TextEditingController();
  final _notes = TextEditingController();
  late final List<DateTime> _days = widget.days ?? nextWeekdays(7);
  late DateTime _day = _days.first;
  SlotDay? _slots;
  List<Session>? _sessions;
  String _pick = '';
  Object? _loadError;
  String _error = '';
  bool _busy = false;
  KitFlow? _flow;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final flow = context.kit.flow;
    if (_flow != flow) {
      _flow = flow;
      _load();
    }
  }

  @override
  void dispose() {
    _name.dispose();
    _emailField.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final api = context.api;
    setState(() => _loadError = null);
    try {
      switch (_flow) {
        case KitFlow.oneToOne:
          setState(() => _slots = null);
          final day = _day;
          final r = await api.slots(ymd(day));
          if (mounted && day == _day) setState(() => _slots = r);
        case KitFlow.group || KitFlow.webinar:
          final r = await api.sessions();
          if (!mounted) return;
          setState(() {
            _sessions = r;
            if (!r.any((s) => s.id == _pick && s.seatsLeft > 0)) {
              _pick = r.where((s) => s.seatsLeft > 0).firstOrNull?.id ?? '';
            }
          });
        case KitFlow.queue || null:
          break;
      }
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  Future<void> _submit() async {
    final kit = context.kit;
    final api = context.api;
    final saved = context.services.bookings;
    setState(() => _error = '');
    if (!(_form.currentState?.validate() ?? false)) return;
    if (kit.flow != KitFlow.queue && _pick.isEmpty) {
      setState(() => _error = kit.flow == KitFlow.oneToOne ? 'Please pick a time.' : 'Please pick a session.');
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await api.createBooking(
        name: _name.text.trim(),
        email: _emailField.text.trim(),
        notes: _notes.text.trim(),
        startsAt: kit.flow == KitFlow.oneToOne ? _pick : null,
        sessionId: kit.flow == KitFlow.group || kit.flow == KitFlow.webinar ? _pick : null,
      );
      await saved.save(SavedBooking(
        id: r.booking.id,
        token: r.guestToken,
        title: r.session.title,
        startsAt: r.session.startsAt,
        name: r.booking.name,
        email: r.booking.email.isNotEmpty ? r.booking.email : _emailField.text.trim(),
      ));
      if (!mounted) return;
      setState(() {
        _busy = false;
        _pick = '';
        _notes.clear();
      });
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => WaitingScreen(bookingId: r.booking.id, token: r.guestToken)));
      if (mounted) _load();
    } on KitApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.message;
      });
      if (e.code == 'taken' || e.code == 'full' || e.code == 'invalid_slot') _load();
    } on KitUnreachable catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = "Can't reach the kit server at ${e.origin}. Please try again.";
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final copy = kit.copy.book;
    return ServerGate(
      child: Form(
        key: _form,
        child: PageBody(
          onRefresh: _load,
          children: [
            PageHead(kit.bookTitle, text: kit.fill(copy['intro'])),
            if (_loadError != null) ...[ProblemPanel(error: _loadError!, onRetry: _load), gap],
            if (_loadError == null && kit.flow == KitFlow.oneToOne) ...[_slotPicker(context), gap],
            if (_loadError == null && (kit.flow == KitFlow.group || kit.flow == KitFlow.webinar)) ...[_sessionPicker(context), gap],
            _details(context),
          ],
        ),
      ),
    );
  }

  Widget _slotPicker(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final slots = _slots;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CardTitle(kit.fill(kit.copy.book['slots'] ?? 'Choose a time')),
          Semantics(
            label: 'Day',
            child: SizedBox(
              height: 64,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _days.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (context, i) {
                  final d = _days[i];
                  final (weekday, date) = formatDay(d);
                  final on = ymd(d) == ymd(_day);
                  return _Choice(
                    key: ValueKey('day-${ymd(d)}'),
                    selected: on,
                    width: 76,
                    onTap: () {
                      setState(() {
                        _day = d;
                        _pick = '';
                      });
                      _load();
                    },
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(weekday, style: TextStyle(fontSize: 12, color: (on ? p.onPrimary : p.text).withValues(alpha: 0.8))),
                        Text(date, style: TextStyle(fontWeight: FontWeight.w600, color: on ? p.onPrimary : p.text)),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
          const SizedBox(height: 16),
          if (slots == null)
            const LoadingView()
          else if (slots.slots.isEmpty)
            Text(kit.fill(kit.copy.book['noSlots'] ?? 'No free times on this day.'), style: TextStyle(color: p.muted))
          else
            Semantics(
              label: 'Time',
              child: LayoutBuilder(builder: (context, box) {
                final columns = (box.maxWidth / 104).floor().clamp(2, 8);
                final width = (box.maxWidth - (columns - 1) * 8) / columns;
                return Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final s in slots.slots)
                      _Choice(
                        key: ValueKey('slot-${s.startsAtRaw}'),
                        width: width,
                        height: 46,
                        selected: _pick == s.startsAtRaw,
                        enabled: s.available,
                        semanticsLabel: '${formatClock(s.startsAt)}${s.available ? '' : ', taken'}',
                        onTap: () => setState(() => _pick = s.startsAtRaw),
                        child: Text(
                          formatClock(s.startsAt),
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            color: _pick == s.startsAtRaw ? p.onPrimary : p.text,
                            decoration: s.available ? null : TextDecoration.lineThrough,
                          ),
                        ),
                      ),
                  ],
                );
              }),
            ),
          const SizedBox(height: 12),
          Text('Times in your time zone (${localZoneLabel(_day)}).', style: TextStyle(color: p.muted, fontSize: 14)),
        ],
      ),
    );
  }

  Widget _sessionPicker(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final copy = kit.copy.book;
    final sessions = _sessions;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CardTitle(kit.fill(kit.vars['nounPlural'] as String)),
          if (sessions == null)
            const LoadingView()
          else if (sessions.isEmpty)
            Text('Nothing scheduled yet.', style: TextStyle(color: p.muted))
          else
            for (final s in sessions) ...[
              KitRow(
                key: ValueKey('session-${s.id}'),
                title: s.title,
                subtitle: '${formatTime(s.startsAt)} · ${s.durationMin} min',
                selected: _pick == s.id,
                enabled: s.seatsLeft > 0,
                onTap: () => setState(() => _pick = s.id),
                trailing: StatusBadge(s.seatsLeft > 0
                    ? kit.fill(copy['seats'] ?? '{count} seats left', {'count': s.seatsLeft})
                    : kit.fill(copy['full'] ?? 'Full')),
              ),
              gapSmall,
            ],
        ],
      ),
    );
  }

  Widget _details(BuildContext context) {
    final kit = context.kit;
    final copy = kit.copy.book;
    final queue = kit.flow == KitFlow.queue;
    return KitCard(
      child: Semantics(
        label: 'Your details',
        container: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_error.isNotEmpty) ...[KitAlert(_error, kind: AlertKind.error), const SizedBox(height: 14)],
            TextFormField(
              controller: _name,
              decoration: InputDecoration(labelText: kit.fill(copy['name'] ?? 'Your name')),
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.name],
              textCapitalization: TextCapitalization.words,
              maxLength: 60,
              validator: (v) => (v ?? '').trim().isEmpty ? 'Please enter your name.' : null,
            ),
            const SizedBox(height: 6),
            TextFormField(
              controller: _emailField,
              decoration: InputDecoration(labelText: kit.fill(copy['email'] ?? 'E-mail')),
              keyboardType: TextInputType.emailAddress,
              autofillHints: const [AutofillHints.email],
              autocorrect: false,
              textInputAction: copy['notes'] != null ? TextInputAction.next : TextInputAction.done,
              validator: (v) {
                final value = (v ?? '').trim();
                if (queue && value.isEmpty) return null;
                return _email.hasMatch(value) ? null : 'Please enter a valid e-mail address.';
              },
            ),
            if (copy['notes'] != null) ...[
              const SizedBox(height: 14),
              TextFormField(
                controller: _notes,
                decoration: InputDecoration(labelText: kit.fill(copy['notes']), alignLabelWithHint: true),
                minLines: 3,
                maxLines: 5,
                maxLength: 500,
              ),
            ],
            if (_price(context) case final price?) ...[
              const SizedBox(height: 14),
              Row(
                key: const ValueKey('book-price'),
                children: [
                  FeatherIcon('credit-card', size: 18, color: KitPalette.of(context).link),
                  const SizedBox(width: 8),
                  Expanded(child: Text(price, style: const TextStyle(fontWeight: FontWeight.w600))),
                ],
              ),
            ],
            const SizedBox(height: 14),
            FilledButton(
              onPressed: _busy ? null : _submit,
              child: Text(_busy ? 'Please wait…' : kit.fill(copy['submit'] ?? 'Book')),
            ),
          ],
        ),
      ),
    );
  }
}

/// "Seat · $25.00" for paid bookings (the server's price, which KIT_PRICE / KIT_CURRENCY can change); null otherwise.
String? _price(BuildContext context) {
  final p = context.services.payments;
  if (p == null || !p.sellsBookings || p.price <= 0) return null;
  final money = formatMoney(p.price, p.currency);
  return p.label.isEmpty ? money : '${context.kit.fill(p.label)} · $money';
}

/// A day or time button: outlined, filled with the primary colour when chosen.
class _Choice extends StatelessWidget {
  const _Choice({super.key, required this.child, required this.selected, required this.onTap, this.enabled = true, this.width, this.height = 64, this.semanticsLabel});

  final Widget child;
  final bool selected;
  final bool enabled;
  final VoidCallback onTap;
  final double? width;
  final double height;
  final String? semanticsLabel;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Semantics(
      button: true,
      selected: selected,
      enabled: enabled,
      label: semanticsLabel,
      excludeSemantics: semanticsLabel != null,
      child: Opacity(
        opacity: enabled ? 1 : 0.4,
        child: Material(
          color: selected ? p.primary : p.card,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: BorderSide(color: selected ? p.primary : p.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: enabled ? onTap : null,
            child: SizedBox(width: width, height: height, child: Center(child: child)),
          ),
        ),
      ),
    );
  }
}
