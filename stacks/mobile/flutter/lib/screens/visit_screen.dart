// The guest's video call: asks the kit API for the join details, opens the meeting with the Meet Hour SDK (a native
// screen over the app) and shows the use case's goodbye when it ends. Not let in yet, or not paid yet (402
// payment_required): back to the booking's page, which shows the waiting room or the payment step. Use cases that sell
// show the shop under the call. The host's side is HostSessionScreen.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/fill.dart';
import '../meeting/meeting_launcher.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/feather.dart';
import '../widgets/problem_panel.dart';
import 'shop.dart';
import 'waiting_screen.dart';

enum MeetingStage { loading, opening, inMeeting, ended, problem }

class VisitScreen extends StatefulWidget {
  const VisitScreen({super.key, required this.bookingId, required this.token});

  final String bookingId;
  final String token;

  @override
  State<VisitScreen> createState() => _VisitScreenState();
}

class _VisitScreenState extends State<VisitScreen> {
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
      final join = await services.api.join(widget.bookingId, widget.token);
      if (!mounted) return;
      setState(() {
        _join = join;
        _stage = MeetingStage.opening;
      });
      final error = await services.meetings.open(
        join,
        subject: kit.fill(kit.copy.visit['title']),
        callbacks: MeetingCallbacks(
          onJoined: () {
            if (mounted) setState(() => _stage = MeetingStage.inMeeting);
          },
          onTerminated: () {
            if (mounted) setState(() => _stage = MeetingStage.ended);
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
      if (e.isNotAdmitted || e.isPaymentRequired) {
        Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
          builder: (_) => WaitingScreen(bookingId: widget.bookingId, token: widget.token),
        ));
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

  void _home() => Navigator.of(context).popUntil((r) => r.isFirst);

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final copy = kit.copy.visit;
    final shop = kit.useCase.sellsProducts ? [gap, ShopSection(bookingId: widget.bookingId)] : const <Widget>[];
    return Scaffold(
      appBar: AppBar(title: Text(kit.fill(copy['title'] ?? 'Video call'))),
      body: switch (_stage) {
        MeetingStage.loading => LoadingView(label: 'Getting your ${kit.vars['noun']} ready…'),
        MeetingStage.problem => PageBody(children: [ProblemPanel(error: _problem!, onRetry: _start, onHome: _home)]),
        MeetingStage.ended => PageBody(children: [
            MeetingEnded(
              message: kit.fill(copy['ended'] ?? 'The meeting has ended.'),
              primary: FilledButton(onPressed: _home, child: const Text('Back to home')),
              secondary: OutlinedButton(onPressed: _start, child: const Text('Join again')),
            ),
            ...shop,
          ]),
        MeetingStage.opening || MeetingStage.inMeeting => PageBody(children: [
            InMeetingCard(
              join: _join!,
              title: kit.fill(copy['title'] ?? 'Video call'),
              text: _stage == MeetingStage.opening ? 'Opening the meeting…' : 'You are in the ${kit.vars['noun']}. It opens over this screen.',
              leaveLabel: kit.fill(copy['leave'] ?? 'Leave'),
              onLeave: () {
                context.services.meetings.close();
                setState(() => _stage = MeetingStage.ended);
              },
            ),
            ...shop,
          ]),
      },
    );
  }
}

/// While the meeting's own screen is up (or opening).
class InMeetingCard extends StatelessWidget {
  const InMeetingCard({super.key, required this.join, required this.title, required this.text, required this.leaveLabel, required this.onLeave, this.notice});

  final JoinInfo join;
  final String title;
  final String text;
  final String leaveLabel;
  final VoidCallback onLeave;

  /// A note above the buttons (the demo observer is visible to others).
  final String? notice;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final expires = join.expiresAt;
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(12)),
              alignment: Alignment.center,
              child: FeatherIcon('video', color: p.link),
            ),
            const SizedBox(width: 12),
            Expanded(child: Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.headlineSmall))),
          ]),
          const SizedBox(height: 12),
          Text(text, style: TextStyle(color: p.muted, fontSize: 16, height: 1.4)),
          if (notice != null && notice!.isNotEmpty) ...[const SizedBox(height: 12), KitAlert(notice!)],
          if (join.demo) ...[
            const SizedBox(height: 12),
            StatusBadge(expires != null ? 'Demo meeting · ends ${formatClock(expires)}' : 'Demo meeting', kind: BadgeKind.wait),
          ],
          const SizedBox(height: 16),
          OutlinedButton.icon(onPressed: onLeave, icon: const FeatherIcon('log-out', size: 18), label: Text(leaveLabel)),
        ],
      ),
    );
  }
}

/// The goodbye after the meeting.
class MeetingEnded extends StatelessWidget {
  const MeetingEnded({super.key, required this.message, required this.primary, this.secondary});

  final String message;
  final Widget primary;
  final Widget? secondary;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(12)),
            alignment: Alignment.center,
            child: FeatherIcon('check-circle', color: p.link),
          ),
          const SizedBox(height: 14),
          Semantics(header: true, liveRegion: true, child: Text(message, style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontSize: 26))),
          const SizedBox(height: 18),
          Wrap(spacing: 10, runSpacing: 10, children: [primary, ?secondary]),
        ],
      ),
    );
  }
}
