// The payment step of a paid booking (paid sessions, marketplace): the amount, paid or not, and "Pay {amount}". Test
// payments say that no money is taken; Stripe opens its Checkout page in the browser and the booking is read again
// when the guest comes back.
import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../app_state.dart';
import '../kit/fill.dart';
import '../theme.dart';
import 'common.dart';
import 'feather.dart';

class PaymentCard extends StatelessWidget {
  const PaymentCard({
    super.key,
    required this.booking,
    required this.onPay,
    required this.onRefresh,
    this.busy = false,
    this.redirected = false,
    this.test = true,
    this.label = '',
  });

  final Booking booking;
  final VoidCallback onPay;
  final VoidCallback onRefresh;
  final bool busy;

  /// Stripe's page was opened: show "Back from payment? Refresh to see it."
  final bool redirected;

  /// Test payments (no STRIPE_SECRET_KEY on the server): nothing is charged.
  final bool test;

  /// What is paid for ("Seat", "Session").
  final String label;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final pay = kit.copy.pay;
    final p = KitPalette.of(context);
    final money = formatMoney(booking.amount, booking.currency);
    final paid = booking.isPaid;
    return Semantics(
      container: true,
      liveRegion: true,
      child: KitCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CardTitle(
              kit.fill(pay['title']),
              trailing: StatusBadge(kit.fill(paid ? pay['paid'] : pay['unpaid']), kind: paid ? BadgeKind.live : BadgeKind.wait),
            ),
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(12)),
                  alignment: Alignment.center,
                  child: FeatherIcon('credit-card', color: p.link),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(money, key: const ValueKey('pay-amount'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontSize: 26)),
                      if (label.isNotEmpty) Text(kit.fill(label), style: TextStyle(color: p.muted, fontSize: 14)),
                    ],
                  ),
                ),
              ],
            ),
            if (!paid) ...[
              const SizedBox(height: 14),
              Text(kit.fill(pay['required']), style: TextStyle(color: p.muted, fontSize: 16, height: 1.4)),
              if (test) ...[const SizedBox(height: 12), KitAlert(kit.fill(pay['test']))],
              if (redirected) ...[
                const SizedBox(height: 12),
                KitAlert(
                  kit.fill(pay['back']),
                  action: TextButton(onPressed: onRefresh, child: const Text('Refresh')),
                ),
              ],
              const SizedBox(height: 16),
              FilledButton.icon(
                key: const ValueKey('pay-button'),
                onPressed: busy ? null : onPay,
                icon: const FeatherIcon('lock', size: 18),
                label: Text(busy ? 'Please wait…' : kit.fill(pay['button'], {'amount': money})),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
