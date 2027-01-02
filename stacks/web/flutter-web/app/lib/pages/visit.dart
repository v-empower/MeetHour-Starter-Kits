// The guest's meeting (/visit/<id>?t=...): asks the kit API for a join token with the booking token and embeds the
// Meet Hour meeting; use cases that sell show the shop under it. Not admitted yet or not paid: back to the waiting room.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../platform/browser.dart' as browser;
import '../router.dart';
import '../widgets/ui.dart';
import 'book.dart';
import 'meeting_frame.dart';
import 'shop.dart';

class VisitPage extends StatefulWidget {
  const VisitPage({super.key, required this.id, this.token});

  final String id;
  final String? token;

  @override
  State<VisitPage> createState() => _VisitPageState();
}

class _VisitPageState extends State<VisitPage> {
  late final String _token = bookingToken(widget.id, widget.token);
  JoinInfo? _join;
  (String, String)? _problem;
  bool _ended = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _start());
  }

  Future<void> _start() async {
    try {
      final join = await context.api.join(widget.id, _token);
      if (mounted) setState(() => _join = join);
    } on KitApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'not_admitted' || e.code == 'payment_required') {
        context.replaceLocation('/visit/${widget.id}/waiting?t=${Uri.encodeQueryComponent(_token)}');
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
    final copy = kit.copy.visit;
    final join = _join;
    final Widget body;
    if (_ended) {
      body = Align(
        alignment: Alignment.centerLeft,
        child: KitCard(
          maxWidth: 560,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Heading(kit.fill(copy['ended']), level: 1, style: KitText.h1(context, size: 28)),
              KitButton('Back to home', onPressed: () => context.go('/')),
            ],
          ),
        ),
      );
    } else if (_problem != null) {
      body = JoinProblem(code: _problem!.$1, message: _problem!.$2);
    } else if (join == null) {
      body = Loading(text: 'Getting your ${kit.vars['noun']} ready…');
    } else {
      final ends = join.demo && join.expiresAt != null ? browser.formatLocalClock(join.expiresAt!) : '';
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MeetingBar(
            title: kit.fill(copy['title']),
            actions: [
              if (join.demo) KitBadge('Demo meeting · ends $ends', kind: BadgeKind.wait),
              KitButton(kit.fill(copy['leave']), kind: BtnKind.ghost, small: true, onPressed: () => setState(() => _ended = true)),
            ],
          ),
          MeetingFrame(join: join, onLeave: () => setState(() => _ended = true), onProblem: (m) => setState(() => _problem = ('script', m))),
          if (kit.sells) ...[const SizedBox(height: 24), ShopView(compact: true, prefillName: join.displayName)],
        ],
      );
    }
    return AppPage(child: body);
  }
}
