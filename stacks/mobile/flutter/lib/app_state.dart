// What every screen needs: the kit (theme, use case, texts), the kit API, what is kept on the phone, the meeting
// launcher, and whether the kit server answers.
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'api/kit_api.dart';
import 'api/models.dart';
import 'kit/kit.dart';
import 'meeting/meeting_launcher.dart';
import 'payments/checkout.dart';
import 'storage/kit_store.dart';

sealed class ServerStatus {
  const ServerStatus();
}

class ServerChecking extends ServerStatus {
  const ServerChecking();
}

class ServerOnline extends ServerStatus {
  const ServerOnline(this.config);
  final ServerConfig config;
}

class ServerOffline extends ServerStatus {
  const ServerOffline(this.error);

  /// KitUnreachable, or a KitApiException when something answered but not like a kit server.
  final Object error;
}

class KitServices {
  KitServices({required Kit kit, required this.api, required KitStore store, required this.meetings, this.checkout = const SystemBrowser()})
      : kit = ValueNotifier(kit),
        bookings = SavedBookings(store),
        orders = SavedOrders(store),
        host = HostSession(store);

  /// The kit server is the source of truth: its theme, use case and app name (GET /api/kit/config, which follows
  /// KIT_THEME / KIT_USE_CASE / KIT_BRAND_* in the kit's .env). The app's own kit.config.json and kit/catalog.json are
  /// only the fallback while the server cannot be reached.
  final ValueNotifier<Kit> kit;
  final ValueNotifier<ServerStatus> server = ValueNotifier(const ServerChecking());
  final KitApi api;
  final SavedBookings bookings;
  final SavedOrders orders;
  final HostSession host;
  final MeetingLauncher meetings;

  /// Opens Stripe Checkout pages in the system browser.
  final CheckoutOpener checkout;
  Kit? _local;
  Future<void>? _connecting;

  /// The bundled kit (kit.config.json + kit/catalog.json), used while the server cannot be reached.
  Kit get bundledKit => _local ?? kit.value;

  /// Asks the kit server for its mode, theme, use case and app name (GET /api/kit/config). One request at a time.
  Future<void> connect() => _connecting ??= _connect().whenComplete(() => _connecting = null);

  Future<void> _connect() async {
    _local ??= kit.value;
    if (server.value is ServerOffline) server.value = const ServerChecking();
    try {
      final config = await api.config();
      kit.value = _local!.withServer(config.raw);
      server.value = ServerOnline(config);
    } catch (e) {
      if (kDebugMode) debugPrint('Kit server: $e');
      // Keep the last theme the server gave (if any) rather than flipping back to the bundled one mid-session.
      server.value = ServerOffline(e);
    }
  }

  ServerConfig? get serverConfig => switch (server.value) { ServerOnline(:final config) => config, _ => null };

  /// Who takes payments (GET /api/kit/config `payments`); while the server has not answered, the use case's own
  /// price with test payments. Null when the use case takes no payments.
  PaymentsConfig? get payments {
    final server = serverConfig;
    if (server != null) return server.payments;
    final p = kit.value.useCase.payment;
    return p == null ? null : PaymentsConfig(provider: 'test', mode: p.mode, price: p.price, currency: p.currency, label: p.label);
  }

  void dispose() {
    kit.dispose();
    server.dispose();
    bookings.dispose();
    orders.dispose();
    api.close();
  }
}

/// Gives screens the services, the current kit and the server status.
class KitScope extends InheritedWidget {
  const KitScope({super.key, required this.services, required this.kit, required this.server, required super.child});

  final KitServices services;
  final Kit kit;
  final ServerStatus server;

  static KitScope of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<KitScope>();
    assert(scope != null, 'No KitScope above this widget');
    return scope!;
  }

  @override
  bool updateShouldNotify(KitScope old) => kit != old.kit || server != old.server || services != old.services;
}

extension KitContext on BuildContext {
  KitScope get scope => KitScope.of(this);
  Kit get kit => KitScope.of(this).kit;

  /// The services never change, so reading them does not rebuild the widget (safe in callbacks and initState).
  KitServices get services => getInheritedWidgetOfExactType<KitScope>()!.services;
  KitApi get api => services.api;
}
