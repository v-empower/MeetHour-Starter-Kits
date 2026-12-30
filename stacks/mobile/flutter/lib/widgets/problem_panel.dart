// Why something could not load or the meeting could not open, and what to do about it: the kit server is not
// reachable (with the address the app tried), demo meetings are unavailable, it is too early, the booking is not paid
// yet (402 payment_required), live mode needs a Meet Hour plan (402 plan_required), or another error.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../app_state.dart';
import '../kit/fill.dart';
import '../theme.dart';
import 'common.dart';
import 'feather.dart';

class ProblemPanel extends StatelessWidget {
  const ProblemPanel({super.key, required this.error, this.onRetry, this.onHome, this.compact = false});

  final Object error;
  final VoidCallback? onRetry;
  final VoidCallback? onHome;

  /// Shorter (no hints), for the top of Home.
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final e = error;
    if (e is KitUnreachable) return UnreachablePanel(error: e, onRetry: onRetry, compact: compact);
    if (e is KitApiException && e.isDemoUnavailable) {
      return DemoUnavailablePanel(message: e.message, onHome: onHome, onRetry: onRetry);
    }
    if (e is KitApiException && e.isTooEarly) {
      final startsAt = DateTime.tryParse(e.body['startsAt']?.toString() ?? '');
      return _Panel(
        icon: 'clock',
        title: 'It is a little early',
        message: startsAt != null
            ? 'You can join from a few minutes before the start (${formatTime(startsAt)}).'
            : e.message,
        actions: [
          if (onRetry != null) FilledButton(onPressed: onRetry, child: const Text('Try again')),
          if (onHome != null) OutlinedButton(onPressed: onHome, child: const Text('Back to home')),
        ],
      );
    }
    if (e is KitApiException && e.isPlanRequired) {
      final kit = context.kit;
      final plan = e.plan ?? kit.useCase.plan;
      final note = kit.copy.plan[plan];
      return _Panel(
        icon: 'award',
        title: 'This needs a Meet Hour plan',
        message: e.message,
        body: [
          if (note != null && note.isNotEmpty) _Hint(kit.fill(note)),
          const _Hint('Demo mode works without any plan. In live mode, the Meet Hour account in the kit\'s .env needs that plan (Meet Hour dashboard › Plans).'),
        ],
        actions: [
          if (onRetry != null) FilledButton(onPressed: onRetry, child: const Text('Try again')),
          if (onHome != null) OutlinedButton(onPressed: onHome, child: const Text('Back to home')),
        ],
      );
    }
    if (e is KitApiException && e.isPaymentRequired) {
      final pay = context.kit.copy.pay;
      return _Panel(
        icon: 'credit-card',
        title: context.kit.fill(pay['title']),
        message: e.message.isNotEmpty ? e.message : context.kit.fill(pay['required']),
        actions: [
          if (onRetry != null) FilledButton(onPressed: onRetry, child: const Text('Try again')),
          if (onHome != null) OutlinedButton(onPressed: onHome, child: const Text('Back to home')),
        ],
      );
    }
    final message = e is KitApiException ? e.message : 'Something went wrong. Please try again.';
    return _Panel(
      icon: 'alert-triangle',
      title: e is KitApiException && e.status == 404 ? 'Not found' : 'The meeting could not open',
      message: message,
      actions: [
        if (onRetry != null) FilledButton(onPressed: onRetry, child: const Text('Try again')),
        if (onHome != null) OutlinedButton(onPressed: onHome, child: const Text('Back to home')),
      ],
    );
  }
}

/// "Can't reach the kit server": the URL tried and how to fix it.
class UnreachablePanel extends StatelessWidget {
  const UnreachablePanel({super.key, required this.error, this.onRetry, this.compact = false});

  final KitUnreachable error;
  final VoidCallback? onRetry;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final origin = error.origin;
    final emulatorHost = origin.contains('10.0.2.2');
    return _Panel(
      icon: 'wifi-off',
      title: "Can't reach the kit server",
      message: 'The app asks the kit\'s web app for bookings and meetings, and nothing answered at:',
      body: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: p.border),
          ),
          child: SelectableText(
            error.url.toString(),
            style: const TextStyle(fontFamily: 'Menlo', fontFamilyFallback: ['monospace'], fontSize: 13),
          ),
        ),
        if (error.reason.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(error.reason, style: TextStyle(color: p.muted, fontSize: 13)),
        ],
        if (compact) ...[
          const SizedBox(height: 10),
          Text(
            'Showing the theme built into the app until the kit server answers.',
            style: TextStyle(color: p.muted, fontSize: 14),
          ),
        ] else ...[
          const SizedBox(height: 14),
          _Hint('Start the web app first (in the kit: docker compose up, or npm run dev in web/).'),
          _Hint(
            emulatorHost
                ? 'On the Android emulator, 10.0.2.2 is your computer. Check the web app runs on that port.'
                : 'On the iOS Simulator, localhost is your computer. Check the web app runs on that port.',
          ),
          _Hint(
            'On a phone, set "apiUrl" in mobile/kit.config.json to your computer\'s address (for example http://192.168.1.20:${Uri.parse(origin).port}) or your deployed web app.',
          ),
        ],
      ],
      actions: [
        if (onRetry != null)
          FilledButton.icon(
            onPressed: onRetry,
            icon: const FeatherIcon('refresh-cw', size: 18),
            label: const Text('Try again'),
          ),
      ],
    );
  }
}

/// 503 demo_unavailable: demo meetings come from the Meet Hour portal, which did not give one.
class DemoUnavailablePanel extends StatelessWidget {
  const DemoUnavailablePanel({super.key, required this.message, this.onHome, this.onRetry});

  final String message;
  final VoidCallback? onHome;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => _Panel(
    icon: 'cloud-off',
    title: 'Demo meetings are not available right now',
    message: message,
    body: const [
      _Hint('Everything else in this kit works in demo mode: booking, the waiting room and the host dashboard.'),
      _Hint(
        'To hold real meetings, use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password '
        'in the kit\'s .env (Meet Hour dashboard › Developers) and restart the web app. This app needs no change.',
      ),
    ],
    actions: [
      if (onRetry != null) FilledButton(onPressed: onRetry, child: const Text('Try again')),
      if (onHome != null) OutlinedButton(onPressed: onHome, child: const Text('Back to home')),
    ],
  );
}

class _Hint extends StatelessWidget {
  const _Hint(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 3, right: 8),
            child: FeatherIcon('chevron-right', size: 16, color: p.link),
          ),
          Expanded(
            child: Text(text, style: TextStyle(color: p.muted, height: 1.4)),
          ),
        ],
      ),
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({
    required this.icon,
    required this.title,
    required this.message,
    this.body = const [],
    this.actions = const [],
  });

  final String icon;
  final String title;
  final String message;
  final List<Widget> body;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Semantics(
      container: true,
      liveRegion: true,
      child: KitCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(12)),
              alignment: Alignment.center,
              child: FeatherIcon(icon, color: p.link),
            ),
            const SizedBox(height: 14),
            Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.headlineSmall)),
            const SizedBox(height: 8),
            Text(message, style: TextStyle(color: p.muted, height: 1.4, fontSize: 16)),
            if (body.isNotEmpty) ...[const SizedBox(height: 14), ...body],
            if (actions.isNotEmpty) ...[
              const SizedBox(height: 16),
              Wrap(spacing: 10, runSpacing: 10, children: actions),
            ],
          ],
        ),
      ),
    );
  }
}

/// The server-status line for screens that need the kit server (and a retry).
class ServerGate extends StatelessWidget {
  const ServerGate({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final scope = context.scope;
    return switch (scope.server) {
      ServerOffline(:final error) => PageBody(
        children: [ProblemPanel(error: error, onRetry: scope.services.connect)],
      ),
      ServerChecking() => const LoadingView(label: 'Connecting to the kit server…'),
      ServerOnline() => child,
    };
  }
}
