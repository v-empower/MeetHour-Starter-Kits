// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone) and goes
// back to the dashboard when the meeting ends. With [observe] (quality review) the supervisor watches silently instead:
// POST /api/kit/host/sessions/{id}/observe, a join with role observer (chat, raise hand and invite off). The demo token
// has no ghost mode, so in demo mode the screen says the observer is visible to others.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../meeting/meeting_launcher.dart';
import '../widgets/common.dart';
import '../widgets/problem_panel.dart';
import 'visit_screen.dart';

class HostSessionScreen extends StatefulWidget {
  const HostSessionScreen({super.key, required this.sessionId, required this.title, this.observe = false});

  final String sessionId;
  final String title;

  /// Watch without being shown (use cases with observer).
  final bool observe;

  @override
  State<HostSessionScreen> createState() => _HostSessionScreenState();
}

class _HostSessionScreenState extends State<HostSessionScreen> {
  MeetingStage _stage = MeetingStage.loading;
  JoinInfo? _join;
  Object? _problem;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _start());
  }

  Future<void> _start() async {
    final kit = context.kit;
    final services = context.services;
    setState(() {
      _stage = MeetingStage.loading;
      _problem = null;
    });
    try {
      final join = widget.observe
          ? await services.api.observe(widget.sessionId)
          : await services.api.hostJoin(widget.sessionId, name: kit.useCase.hostLabel);
      if (!mounted) return;
      setState(() {
        _join = join;
        _stage = MeetingStage.opening;
      });
      final error = await services.meetings.open(
        join,
        subject: widget.title,
        callbacks: MeetingCallbacks(
          onJoined: () {
            if (mounted) setState(() => _stage = MeetingStage.inMeeting);
          },
          onTerminated: () {
            if (mounted && Navigator.of(context).canPop()) Navigator.of(context).pop(true);
          },
        ),
      );
      if (!mounted) return;
      if (error != null) {
        setState(() {
          _problem = KitApiException(code: 'sdk', message: 'The Meet Hour SDK could not open the meeting: $error', status: 0);
          _stage = MeetingStage.problem;
        });
      } else if (_stage == MeetingStage.opening) {
        setState(() => _stage = MeetingStage.inMeeting);
      }
    } on KitApiException catch (e) {
      if (!mounted) return;
      if (e.isHostAuth) {
        Navigator.of(context).pop(false);
        return;
      }
      setState(() {
        _problem = e;
        _stage = MeetingStage.problem;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _problem = e;
        _stage = MeetingStage.problem;
      });
    }
  }

  void _back() => Navigator.of(context).pop(true);

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final observer = kit.copy.observer;
    final join = _join;
    final visible = widget.observe && join != null && (join.observerVisible || join.demo);
    return Scaffold(
      appBar: AppBar(title: Text(widget.observe ? kit.fill(observer['title']) : '${kit.useCase.hostLabel} view')),
      body: switch (_stage) {
        MeetingStage.loading => LoadingView(label: widget.observe ? kit.fill(observer['hint']) : 'Starting…'),
        MeetingStage.problem => PageBody(children: [ProblemPanel(error: _problem!, onRetry: _start, onHome: _back)]),
        MeetingStage.ended => PageBody(children: [
            MeetingEnded(message: 'The ${kit.vars['noun']} has ended.', primary: FilledButton(onPressed: _back, child: const Text('Back to dashboard'))),
          ]),
        MeetingStage.opening || MeetingStage.inMeeting => PageBody(children: [
            InMeetingCard(
              join: _join!,
              title: widget.title,
              text: widget.observe
                  ? kit.fill(observer['hint'])
                  : _stage == MeetingStage.opening
                      ? 'Opening the meeting as ${kit.useCase.hostLabel.toLowerCase()}…'
                      : 'You are the moderator: let people in from the lobby and end the meeting for everyone.',
              notice: visible ? kit.fill(observer['visible']) : null,
              leaveLabel: 'Back to dashboard',
              onLeave: () {
                context.services.meetings.close();
                _back();
              },
            ),
          ]),
      },
    );
  }
}
