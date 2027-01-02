// What the meeting pages share: the bar above the meeting, the meeting's frame, and why a meeting could not open.
import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../router.dart';
import '../theme.dart';
import '../platform/meeting.dart';
import '../widgets/ui.dart';

/// .meeting-bar: the page title and its buttons.
class MeetingBar extends StatelessWidget {
  const MeetingBar({super.key, required this.title, required this.actions});

  final String title;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 10,
      runSpacing: 10,
      children: [
        Heading(title, level: 1, bottom: 0, style: KitText.h1(context, size: 24)),
        Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: actions),
      ],
    ),
  );
}

/// .meeting: the embedded meeting, min(78vh, 760px) tall (420 at least), with rounded corners.
class MeetingFrame extends StatelessWidget {
  const MeetingFrame({super.key, required this.join, required this.onLeave, required this.onProblem});

  final JoinInfo join;
  final VoidCallback onLeave;
  final void Function(String message) onProblem;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final height = (MediaQuery.sizeOf(context).height * 0.78).clamp(0, 760).toDouble();
    return Container(
      key: const ValueKey('meeting'),
      height: height < 420 ? 420 : height,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: const Color(0xFF0B1220),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.border),
      ),
      child: MeetingEmbed(join: join, onLeave: onLeave, onProblem: onProblem),
    );
  }
}

/// Why the meeting could not open, and what to do about it.
class JoinProblem extends StatelessWidget {
  const JoinProblem({super.key, required this.code, required this.message});

  final String code;
  final String message;

  @override
  Widget build(BuildContext context) {
    final demo = code == 'demo_unavailable';
    return Align(
      alignment: Alignment.centerLeft,
      child: KitCard(
        maxWidth: 680,
        child: Semantics(
          liveRegion: true,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Heading(
                demo
                    ? 'Demo meetings are not available right now'
                    : code == 'too_early'
                    ? 'It is a little early'
                    : 'The meeting could not open',
                level: 1,
                style: KitText.h1(context, size: 26),
              ),
              Para(message, style: KitText.muted(context)),
              if (demo)
                const RichPara([
                  'Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in ',
                  Code('.env'),
                  ' (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.',
                ]),
              KitButton('Back to home', kind: BtnKind.ghost, onPressed: () => context.go('/')),
            ],
          ),
        ),
      ),
    );
  }
}
