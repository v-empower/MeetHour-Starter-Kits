// Test helpers: a kit from the fake catalog (test/fixtures/fake_catalog.json), a fake kit server (http MockClient with
// routes), a fake meeting launcher, a fake browser for Stripe Checkout, and the app wrapped for widget tests.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit/api/kit_api.dart';
import 'package:meethour_starter_kit/api/models.dart';
import 'package:meethour_starter_kit/app.dart';
import 'package:meethour_starter_kit/app_state.dart';
import 'package:meethour_starter_kit/kit/catalog.dart';
import 'package:meethour_starter_kit/kit/kit.dart';
import 'package:meethour_starter_kit/meeting/meeting_launcher.dart';
import 'package:meethour_starter_kit/payments/checkout.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';
import 'package:meethour_starter_kit/theme.dart';

Map<String, dynamic> readJson(String path) => jsonDecode(File(path).readAsStringSync()) as Map<String, dynamic>;

Catalog fakeCatalog() => Catalog.fromJson(readJson('test/fixtures/fake_catalog.json'));

Kit fakeKit({String theme = 'harbor', String? useCase, Map<String, dynamic> extra = const {}}) =>
    Kit.resolve(fakeCatalog(), KitConfig.fromJson({'theme': theme, 'useCase': ?useCase, ...extra}));

/// The full 22-theme catalog: kit/catalog.json (written by the kit generator) or, in the starter kits repository,
/// catalog/kit-catalog.json. Null when neither is there.
Map<String, dynamic>? realCatalogJson() {
  for (final path in ['kit/catalog.json', '../../../catalog/kit-catalog.json']) {
    final f = File(path);
    if (f.existsSync()) return jsonDecode(f.readAsStringSync()) as Map<String, dynamic>;
  }
  return null;
}

class Call {
  Call(this.request, this.body);
  final http.BaseRequest request;
  final Map<String, dynamic> body;
  String get method => request.method;
  String get path => request.url.path;
}

typedef Route = Object? Function(Call call);

/// A kit server: `'GET /api/kit/config': (call) => {...}`. A route returns a JSON map (200), a (status, json) record,
/// or throws. Unknown routes answer 404 like the kit API.
class FakeServer {
  FakeServer(this.routes);

  final Map<String, Route> routes;
  final List<Call> calls = [];

  http.Client client() => MockClient((req) async {
        final body = req.body.isEmpty ? <String, dynamic>{} : asMap(jsonDecode(req.body));
        final call = Call(req, body);
        calls.add(call);
        final route = routes['${req.method} ${req.url.path}'];
        if (route == null) return http.Response(jsonEncode({'error': 'not_found', 'message': 'No such kit API route.'}), 404);
        final out = route(call);
        if (out is (int, Map<String, dynamic>)) return http.Response(jsonEncode(out.$2), out.$1, headers: {'content-type': 'application/json'});
        return http.Response(jsonEncode(out), 200, headers: {'content-type': 'application/json'});
      });

  KitApi api() => KitApi('http://kit.test', client: client());

  Iterable<Call> called(String method, String path) => calls.where((c) => c.method == method && c.path == path);
}

/// GET /api/kit/config for a kit.
Map<String, dynamic> configAnswer({String mode = 'demo', String? hostCodeHint = 'demo', Map<String, dynamic>? payments}) =>
    {'mode': mode, 'hostCodeHint': hostCodeHint, 'conference': {'domain': 'meethour.io'}, 'payments': payments};

/// GET /api/kit/config `payments` of a paid-bookings kit (test payments unless [provider] is stripe).
Map<String, dynamic> bookingPayments({String provider = 'test'}) =>
    {'provider': provider, 'mode': 'booking', 'price': 2500, 'currency': 'USD', 'label': 'Seat'};

/// GET /api/kit/config `payments` of a kit that sells products.
Map<String, dynamic> productPayments({String provider = 'test'}) =>
    {'provider': provider, 'mode': 'products', 'price': null, 'currency': 'USD', 'label': null};

/// Stripe Checkout pages the app asked the browser to open.
class FakeCheckout implements CheckoutOpener {
  final List<Uri> opened = [];
  bool result = true;

  @override
  Future<bool> open(Uri url) async {
    opened.add(url);
    return result;
  }
}

class FakeLauncher implements MeetingLauncher {
  final List<JoinInfo> opened = [];
  MeetingCallbacks? callbacks;
  String? failWith;
  int closed = 0;

  @override
  Future<String?> open(JoinInfo join, {String? subject, MeetingCallbacks callbacks = const MeetingCallbacks()}) async {
    opened.add(join);
    this.callbacks = callbacks;
    return failWith;
  }

  @override
  void close() => closed++;

  void end() => callbacks?.onTerminated?.call();
}

KitServices fakeServices(Kit kit, FakeServer server, {FakeLauncher? launcher, MemoryKitStore? store, FakeCheckout? checkout}) => KitServices(
      kit: kit,
      api: server.api(),
      store: store ?? MemoryKitStore(),
      meetings: launcher ?? FakeLauncher(),
      checkout: checkout ?? FakeCheckout(),
    );

/// The whole app with fake services.
Future<void> pumpApp(WidgetTester tester, KitServices services, {ThemeMode mode = ThemeMode.light}) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(KitApp(services: services, themeMode: mode));
  await tester.pumpAndSettle();
}

/// One screen inside the kit's scope and theme.
Future<void> pumpScreen(WidgetTester tester, KitServices services, Widget screen, {Brightness brightness = Brightness.light, ServerStatus? server}) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ListenableBuilder(
    listenable: Listenable.merge([services.kit, services.server]),
    builder: (context, _) {
      final tokens = tokensFor(services.kit.value.theme.colors);
      return KitScope(
        services: services,
        kit: services.kit.value,
        server: server ?? services.server.value,
        child: MaterialApp(
          theme: buildTheme(brightness == Brightness.light ? tokens.light : tokens.dark, brightness),
          home: Scaffold(body: screen),
        ),
      );
    },
  ));
}
