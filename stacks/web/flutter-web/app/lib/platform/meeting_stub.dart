// meeting.dart off the browser (flutter test): a placeholder where the meeting's iframe goes.
import 'package:material_ui/material_ui.dart';

import '../api/models.dart';

class MeetingEmbed extends StatelessWidget {
  const MeetingEmbed({super.key, required this.join, required this.onLeave, required this.onProblem});

  final JoinInfo join;
  final VoidCallback onLeave;
  final void Function(String message) onProblem;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Meet Hour meeting ${join.meetingId}',
    child: const SizedBox.expand(key: ValueKey('meeting-embed')),
  );
}
