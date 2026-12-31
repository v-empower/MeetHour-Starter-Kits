// The shop of use cases that sell products (live shopping) or take gifts (fundraising): GET /api/kit/products, a
// sheet that asks for name, e-mail and quantity, then POST /api/kit/orders. Test payments answer the order paid at
// once; Stripe answers a Checkout page that opens in the browser. Each order's token is kept on the phone, and the
// order is read again (GET /api/kit/orders/{id}, X-Order-Token) when the person comes back to the app.
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/fill.dart';
import '../storage/kit_store.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/feather.dart';

final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

/// The products and the orders made on this phone. [bookingId] picks whose name and e-mail fill in the form (else
/// the latest booking on this phone).
class ShopSection extends StatefulWidget {
  const ShopSection({super.key, this.bookingId});

  final String? bookingId;

  @override
  State<ShopSection> createState() => _ShopSectionState();
}

class _ShopSectionState extends State<ShopSection> with WidgetsBindingObserver {
  List<Product>? _products;
  List<Order> _orders = const [];
  Object? _error;
  late final SavedOrders _saved = context.services.orders;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _saved.addListener(_loadOrders);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadProducts();
      _loadOrders();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _saved.removeListener(_loadOrders);
    super.dispose();
  }

  // Back from Stripe Checkout: read the orders again.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _loadOrders();
  }

  Future<void> _loadProducts() async {
    if (!mounted) return;
    final api = context.api;
    setState(() => _error = null);
    try {
      final products = await api.products();
      if (mounted) setState(() => _products = products);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _loadOrders() async {
    if (!mounted) return;
    final api = context.api;
    final saved = await _saved.all();
    final orders = <Order>[];
    for (final s in saved.take(5)) {
      try {
        orders.add(await api.order(s.id, s.token));
      } catch (_) {
        // Gone from the server (a new demo store) or not reachable: leave it out.
      }
    }
    if (mounted) setState(() => _orders = orders);
  }

  Future<(String, String)> _prefill() async {
    final all = await context.services.bookings.all();
    SavedBooking? b;
    for (final x in all) {
      if (x.id == widget.bookingId) b = x;
    }
    b ??= all.isEmpty ? null : all.last;
    return (b?.name ?? '', b?.email ?? '');
  }

  Future<void> _buy(Product product) async {
    final (name, email) = await _prefill();
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (_) => BuyForm(product: product, name: name, email: email),
    );
    _loadOrders();
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final shop = kit.copy.shop;
    final p = KitPalette.of(context);
    final test = context.services.payments?.isTest ?? true;
    final products = _products;
    return KitCard(
      key: const ValueKey('shop'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CardTitle(kit.fill(shop['title'])),
          if (test) ...[Text(kit.fill(kit.copy.pay['test']), style: TextStyle(color: p.muted, fontSize: 14)), const SizedBox(height: 12)],
          if (_error != null)
            KitAlert(
              _error is KitApiException ? (_error as KitApiException).message : "Can't reach the kit server.",
              kind: AlertKind.error,
              action: TextButton(onPressed: _loadProducts, child: const Text('Try again')),
            )
          else if (products == null)
            const LoadingView()
          else
            for (final product in products) ...[
              ProductRow(product: product, buyLabel: kit.fill(shop['buy']), onBuy: () => _buy(product)),
              gapSmall,
            ],
          if (_orders.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(kit.fill(shop['orders']), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            for (final o in _orders) ...[OrderRow(order: o), gapSmall],
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(onPressed: _loadOrders, icon: const FeatherIcon('refresh-cw', size: 16), label: const Text('Refresh')),
            ),
          ],
        ],
      ),
    );
  }
}

/// A product: icon tile (or its picture), name, description, price and the buy button.
class ProductRow extends StatelessWidget {
  const ProductRow({super.key, required this.product, required this.buyLabel, required this.onBuy});

  final Product product;
  final String buyLabel;
  final VoidCallback onBuy;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final tile = Container(
      width: 48,
      height: 48,
      decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(12)),
      clipBehavior: Clip.antiAlias,
      alignment: Alignment.center,
      child: product.imageUrl.startsWith('http')
          ? Image.network(product.imageUrl, width: 48, height: 48, fit: BoxFit.cover,
              errorBuilder: (_, _, _) => FeatherIcon('shopping-bag', color: p.link))
          : FeatherIcon('shopping-bag', color: p.link),
    );
    return Container(
      key: ValueKey('product-${product.id}'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(12), border: Border.all(color: p.border)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          ExcludeSemantics(child: tile),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(product.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                if (product.description.isNotEmpty)
                  Padding(padding: const EdgeInsets.only(top: 2), child: Text(product.description, style: TextStyle(color: p.muted, fontSize: 14, height: 1.35))),
                const SizedBox(height: 4),
                Text(formatMoney(product.price, product.currency), style: TextStyle(color: p.link, fontWeight: FontWeight.w700)),
              ],
            ),
          ),
          const SizedBox(width: 10),
          FilledButton(
            onPressed: onBuy,
            style: FilledButton.styleFrom(minimumSize: const Size(64, 44)),
            child: Text(buyLabel, semanticsLabel: '$buyLabel: ${product.name}'),
          ),
        ],
      ),
    );
  }
}

/// One order: product × quantity, amount, paid or not.
class OrderRow extends StatelessWidget {
  const OrderRow({super.key, required this.order, this.showBuyer = false});

  final Order order;
  final bool showBuyer;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final pay = kit.copy.pay;
    final p = KitPalette.of(context);
    final money = formatMoney(order.amount, order.currency);
    return KitRow(
      key: ValueKey('order-${order.id}'),
      title: order.quantity > 1 ? '${order.productName} × ${order.quantity}' : order.productName,
      subtitle: showBuyer ? '${order.buyerName} · ${order.buyerEmail} · ${formatTime(order.createdAt)}' : formatTime(order.createdAt),
      trailing: Wrap(spacing: 10, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
        Text(money, style: TextStyle(fontWeight: FontWeight.w700, color: p.text)),
        StatusBadge(kit.fill(order.isPaid ? pay['paid'] : pay['unpaid']), kind: order.isPaid ? BadgeKind.live : BadgeKind.wait),
      ]),
    );
  }
}

/// The buy (or give) sheet: name, e-mail and quantity, then the order.
class BuyForm extends StatefulWidget {
  const BuyForm({super.key, required this.product, this.name = '', this.email = ''});

  final Product product;
  final String name;
  final String email;

  @override
  State<BuyForm> createState() => _BuyFormState();
}

class _BuyFormState extends State<BuyForm> {
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: widget.name);
  late final _emailField = TextEditingController(text: widget.email);
  int _quantity = 1;
  bool _busy = false;
  String _error = '';
  Order? _order;
  bool _redirected = false;

  @override
  void dispose() {
    _name.dispose();
    _emailField.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final services = context.services;
    if (!(_form.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      final r = await services.api.createOrder(
        productId: widget.product.id,
        quantity: _quantity,
        name: _name.text.trim(),
        email: _emailField.text.trim(),
      );
      await services.orders.save(SavedOrder(id: r.order.id, token: r.orderToken, createdAt: DateTime.now()));
      if (!mounted) return;
      setState(() => _order = r.order);
      final url = r.checkoutUrl;
      if (url != null && !r.order.isPaid) {
        final opened = await services.checkout.open(Uri.parse(url));
        if (!mounted) return;
        setState(() {
          _redirected = true;
          if (!opened) _error = 'The payment page could not open: $url';
        });
      }
    } on KitApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } on KitUnreachable catch (e) {
      if (mounted) setState(() => _error = "Can't reach the kit server at ${e.origin}.");
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _refresh() async {
    final order = _order;
    if (order == null) return;
    final services = context.services;
    for (final s in await services.orders.all()) {
      if (s.id != order.id) continue;
      try {
        final fresh = await services.api.order(s.id, s.token);
        if (mounted) setState(() => _order = fresh);
      } catch (_) {}
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final shop = kit.copy.shop;
    final pay = kit.copy.pay;
    final book = kit.copy.book;
    final p = KitPalette.of(context);
    final product = widget.product;
    final total = formatMoney(product.price * _quantity, product.currency);
    final test = context.services.payments?.isTest ?? true;
    final order = _order;

    final List<Widget> body;
    if (order != null && order.isPaid) {
      body = [
        Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(color: p.iconTint, borderRadius: BorderRadius.circular(12)),
          alignment: Alignment.center,
          child: FeatherIcon('check-circle', color: p.link),
        ),
        const SizedBox(height: 12),
        Semantics(liveRegion: true, child: Text(kit.fill(shop['ordered']), style: Theme.of(context).textTheme.headlineSmall)),
        const SizedBox(height: 12),
        OrderRow(order: order),
        if (test) ...[const SizedBox(height: 12), KitAlert(kit.fill(pay['test']))],
        const SizedBox(height: 16),
        FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Done')),
      ];
    } else if (order != null) {
      // Stripe Checkout is open in the browser.
      body = [
        Text(product.name, style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 12),
        OrderRow(order: order),
        const SizedBox(height: 12),
        KitAlert(kit.fill(_redirected ? pay['back'] : pay['redirect']), action: TextButton(onPressed: _refresh, child: const Text('Refresh'))),
        if (_error.isNotEmpty) ...[const SizedBox(height: 12), KitAlert(_error, kind: AlertKind.error)],
        const SizedBox(height: 16),
        OutlinedButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Close')),
      ];
    } else {
      body = [
        Text(product.name, style: Theme.of(context).textTheme.headlineSmall),
        if (product.description.isNotEmpty) ...[const SizedBox(height: 4), Text(product.description, style: TextStyle(color: p.muted))],
        const SizedBox(height: 16),
        if (_error.isNotEmpty) ...[KitAlert(_error, kind: AlertKind.error), const SizedBox(height: 12)],
        TextFormField(
          controller: _name,
          decoration: InputDecoration(labelText: kit.fill(book['name'] ?? 'Your name')),
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.name],
          textCapitalization: TextCapitalization.words,
          maxLength: 60,
          validator: (v) => (v ?? '').trim().isEmpty ? 'Please enter your name.' : null,
        ),
        const SizedBox(height: 6),
        TextFormField(
          controller: _emailField,
          decoration: InputDecoration(labelText: kit.fill(book['email'] ?? 'E-mail')),
          keyboardType: TextInputType.emailAddress,
          autofillHints: const [AutofillHints.email],
          autocorrect: false,
          textInputAction: TextInputAction.done,
          validator: (v) => _email.hasMatch((v ?? '').trim()) ? null : 'Please enter a valid e-mail address.',
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(child: Text(kit.fill(shop['quantity']), style: const TextStyle(fontSize: 16))),
            IconButton.outlined(
              onPressed: _quantity > 1 ? () => setState(() => _quantity--) : null,
              icon: const FeatherIcon('minus', size: 18),
              tooltip: 'Fewer',
            ),
            SizedBox(
              width: 44,
              child: Text('$_quantity', key: const ValueKey('quantity'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            ),
            IconButton.outlined(
              onPressed: _quantity < 10 ? () => setState(() => _quantity++) : null,
              icon: const FeatherIcon('plus', size: 18),
              tooltip: 'More',
            ),
          ],
        ),
        if (test) ...[const SizedBox(height: 14), KitAlert(kit.fill(pay['test']))],
        const SizedBox(height: 16),
        FilledButton(
          key: const ValueKey('order-submit'),
          onPressed: _busy ? null : _submit,
          child: Text(_busy ? 'Please wait…' : '${kit.fill(shop['buy'])} · $total'),
        ),
      ];
    }

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
        child: Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: body),
        ),
      ),
    );
  }
}
