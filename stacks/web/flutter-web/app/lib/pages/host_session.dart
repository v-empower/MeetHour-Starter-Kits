// The host's side of a session (/host/session/<id>): joins as moderator (admits from the lobby, ends the meeting for
// everyone), or with ?observe=1 (quality review) watches silently: read-only buttons, hidden in live mode. Signed out:
// back to the host dashboard's sign-in.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../router.dart';
import '../widgets/ui.dart';
import 'meeting_frame.dart';

class HostSessionPage extends StatefulWidget {
  const HostSessionPage({super.key, required this.id, this.observe = false});

  final String id;
  final bool observe;

  @override
  State<HostSessionPage> createState() => _HostSessionPageState();
}

class _HostSessionPageState extends State<HostSessionPage> {
  JoinInfo? _join;
  (String, String)? _problem;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _start());
  }

  Future<void> _start() async {
    final kit = context.kit;
    try {
      final join = widget.observe ? await context.api.observe(widget.id) : await context.api.hostJoin(widget.id, name: kit.useCase.hostLabel);
      if (mounted) setState(() => _join = join);
    } on KitApiException catch (e) {
      if (!mounted) return;
      if (e.status == 401) {
        context.replaceLocation('/host');
      } else {
        setState(() => _problem = (e.code, e.message));
      }
    } catch (e) {
      if (mounted) setState(() => _problem = ('network', e.toString()));
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final o = kit.copy.observer;
    final join = _join;
    final Widget body;
    if (_problem != null) {
      body = JoinProblem(code: _problem!.$1, message: _problem!.$2);
    } else if (join == null) {
      body = const Loading(text: 'Starting…');
    } else {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MeetingBar(
            title: widget.observe ? (o['title'] ?? 'Observing') : '${kit.useCase.hostLabel} view',
            actions: [
              if (join.demo) const KitBadge('Demo meeting', kind: BadgeKind.wait),
              KitButton('Back to dashboard', kind: BtnKind.ghost, small: true, onPressed: () => context.go('/host')),
            ],
          ),
          if (widget.observe) KitAlert(kit.fill(join.observerVisible ? o['visible'] : o['hint'])),
          MeetingFrame(join: join, onLeave: () => context.go('/host'), onProblem: (m) => setState(() => _problem = ('script', m))),
        ],
      );
    }
    return AppPage(child: body);
  }
}
