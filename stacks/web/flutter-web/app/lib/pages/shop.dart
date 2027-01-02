// Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay (Stripe
// Checkout or test payments). Orders are remembered in this browser with their private token ('kit-orders', like the
// other web kits) so their status shows here. On the home page and, compact, under the meeting.
import 'dart:convert';

import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../platform/browser.dart' as browser;
import '../theme.dart';
import '../widgets/feather.dart';
import '../widgets/ui.dart';

const _ordersKey = 'kit-orders';

/// The orders this browser placed: [{ id, token }], oldest first.
List<Map<String, String>> savedOrders() {
  try {
    final list = jsonDecode(browser.readSetting(_ordersKey) ?? '[]');
    return [
      for (final o in list as List)
        if (o is Map && o['id'] is String && o['token'] is String) {'id': o['id'] as String, 'token': o['token'] as String},
    ];
  } catch (_) {
    return [];
  }
}

void saveOrder(String id, String token) {
  final list = [
    ...savedOrders(),
    {'id': id, 'token': token},
  ];
  browser.writeSetting(_ordersKey, jsonEncode(list.length > 20 ? list.sublist(list.length - 20) : list));
}

class ShopView extends StatefulWidget {
  const ShopView({super.key, this.compact = false, this.prefillName = ''});

  /// Under the meeting: a smaller heading and narrower product cards.
  final bool compact;
  final String prefillName;

  @override
  State<ShopView> createState() => _ShopViewState();
}

class _ShopViewState extends State<ShopView> {
  List<Product>? _products;
  String _loadError = '';
  Product? _picked;
  String _error = '';
  bool _busy = false;
  List<Order> _orders = [];
  late final _name = TextEditingController(text: widget.prefillName);
  final _email = TextEditingController();
  final _quantity = TextEditingController(text: '1');

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _quantity.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final products = await context.api.products();
      if (!mounted) return;
      setState(() => _products = products);
      await _refreshOrders();
    } catch (e) {
      if (mounted) setState(() => _loadError = e.toString());
    }
  }

  Future<void> _refreshOrders() async {
    final api = context.api;
    final saved = savedOrders();
    final last = saved.length > 5 ? saved.sublist(saved.length - 5) : saved;
    final orders = await Future.wait(last.map((s) => api.order(s['id']!, s['token']!).then<Order?>((o) => o).catchError((Object _) => null)));
    if (mounted) setState(() => _orders = orders.whereType<Order>().toList().reversed.toList());
  }

  void _pick(Product? product) => setState(() {
    _picked = product;
    _error = '';
  });

  Future<void> _submit(Product product) async {
    if (_name.text.trim().isEmpty || _email.text.trim().isEmpty) {
      setState(() => _error = 'Please fill in your name and e-mail.');
      return;
    }
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      final r = await context.api.createOrder(
        productId: product.id,
        quantity: int.tryParse(_quantity.text.trim()) ?? 1,
        name: _name.text.trim(),
        email: _email.text.trim(),
        returnUrl: browser.currentUrl(),
      );
      saveOrder(r.order.id, r.orderToken);
      if (r.checkoutUrl != null) return browser.goToUrl(r.checkoutUrl!); // Stripe Checkout brings the buyer back here
      if (!mounted) return;
      setState(() {
        _busy = false;
        _picked = null;
      });
      await _refreshOrders();
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e is KitApiException ? e.message : e.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final shop = kit.copy.shop;
    final pay = kit.copy.pay;
    if (_loadError.isNotEmpty) return KitAlert(_loadError, error: true);
    final products = _products;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Heading(kit.fill(shop['title']), style: widget.compact ? KitText.h2(context) : KitText.h2(context, size: clampVw(context, 26, 3.4, 36))),
        if (kit.payments?.isTest ?? true) SideNote(kit.fill(pay['test']), top: 0),
        const SizedBox(height: 18),
        if (products == null)
          const Loading()
        else
          KitGrid(
            min: widget.compact ? 200 : 220,
            gap: 16,
            children: [for (final p in products) _ProductCard(product: p, picked: _picked?.id == p.id, onBuy: () => _pick(p))],
          ),
        if (_picked != null) ...[const SizedBox(height: 18), _orderForm(_picked!)],
        if (_error.isNotEmpty && _picked == null) ...[const SizedBox(height: 12), KitAlert(_error, error: true)],
        if (_orders.isNotEmpty) ...[
          const SizedBox(height: 16),
          Semantics(
            liveRegion: true,
            child: KitList(
              children: [
                for (final o in _orders)
                  ListRow(
                    key: ValueKey('order-${o.id}'),
                    title: '${o.productName}${o.quantity > 1 ? ' × ${o.quantity}' : ''}',
                    subtitle: browser.formatMoney(o.amount, o.currency),
                    trailing: [KitBadge(o.isPaid ? kit.fill(pay['paid']) : kit.fill(pay['unpaid']), kind: o.isPaid ? BadgeKind.live : BadgeKind.wait)],
                  ),
                if (_orders.any((o) => o.isPaid)) Text(kit.fill(shop['ordered']), style: KitText.muted(context)),
              ],
            ),
          ),
        ],
      ],
    );
  }

  Widget _orderForm(Product product) {
    final kit = context.kit;
    final pay = kit.copy.pay;
    final price = browser.formatMoney(product.price, product.currency);
    final stripe = !(kit.payments?.isTest ?? true);
    return KitCard(
      key: const ValueKey('order-form'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading('${product.name} · $price', level: 3, style: KitText.h3(context)),
          if (_error.isNotEmpty) KitAlert(_error, error: true),
          KitGrid(
            min: 200,
            gap: 14,
            rowGap: 0,
            children: [
              KitField(
                label: 'Your name',
                child: KitInput(controller: _name, label: 'Your name', maxLength: 60, autofill: const [AutofillHints.name]),
              ),
              KitField(
                label: 'E-mail',
                child: KitInput(controller: _email, label: 'E-mail', keyboardType: TextInputType.emailAddress, autofill: const [AutofillHints.email]),
              ),
              KitField(
                label: kit.fill(kit.copy.shop['quantity']),
                child: KitInput(
                  controller: _quantity,
                  label: kit.fill(kit.copy.shop['quantity']),
                  keyboardType: TextInputType.number,
                  maxLength: 2,
                  digitsOnly: true,
                ),
              ),
            ],
          ),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              KitButton(
                _busy && stripe ? kit.fill(pay['redirect']) : kit.fill(pay['button'], {'amount': price}),
                onPressed: _busy ? null : () => _submit(product),
                buttonKey: const ValueKey('order-submit'),
              ),
              KitButton('Cancel', kind: BtnKind.ghost, onPressed: () => _pick(null)),
            ],
          ),
        ],
      ),
    );
  }
}

class _ProductCard extends StatelessWidget {
  const _ProductCard({required this.product, required this.picked, required this.onBuy});

  final Product product;
  final bool picked;
  final VoidCallback onBuy;

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final p = KitPalette.of(context);
    final image = product.imageUrl;
    return Container(
      key: ValueKey('product-${product.id}'),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        boxShadow: picked ? [BoxShadow(color: p.primary.withValues(alpha: 0.35), spreadRadius: 2)] : null,
      ),
      child: KitCard(
        borderColor: picked ? p.primary : null,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            IconTile(
              kit.shopIcon,
              child: image.isEmpty
                  ? null
                  : Image.network(
                      image,
                      fit: BoxFit.cover,
                      width: 44,
                      height: 44,
                      webHtmlElementStrategy: WebHtmlElementStrategy.fallback,
                      errorBuilder: (_, _, _) => FeatherIcon(kit.shopIcon, color: p.link),
                    ),
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Heading(product.name, level: 3, bottom: 0, style: KitText.h3(context)),
            ),
            if (product.description.isNotEmpty) Para(product.description, style: KitText.muted(context), bottom: 12),
            const Spacer(),
            // .product-foot: the price at the left, the button at the right.
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 10,
                runSpacing: 10,
                children: [
                  Text(browser.formatMoney(product.price, product.currency), style: KitText.body(context).copyWith(fontWeight: FontWeight.w700)),
                  Semantics(
                    selected: picked,
                    child: KitButton(kit.fill(kit.copy.shop['buy']), small: true, onPressed: onBuy, buttonKey: ValueKey('buy-${product.id}')),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
