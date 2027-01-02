// Test helpers: the catalog (../kit/catalog.json in a kit, or the starter kits repository's catalog), GET /api/kit/config
// as the server answers it for a theme and use case, a fake kit server (http MockClient with routes) shaped by the use
// case, and the whole app at an address, a width and a colour scheme.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit_web/api/kit_api.dart';
import 'package:meethour_starter_kit_web/api/models.dart';
import 'package:meethour_starter_kit_web/app.dart';
import 'package:meethour_starter_kit_web/platform/browser_stub.dart' as browser;
import 'package:meethour_starter_kit_web/router.dart';

/// kit/catalog.json (written into the web folder by the kit generator) or, in the starter kits repository, the catalog.
Map<String, dynamic> catalogJson() {
  for (final path in ['../kit/catalog.json', '../../../../catalog/kit-catalog.json']) {
    final f = File(path);
    if (f.existsSync()) return jsonDecode(f.readAsStringSync()) as Map<String, dynamic>;
  }
  throw StateError('No catalog: run node scripts/create-kit.mjs --in-place --stack flutter-web in the starter kits repository');
}

/// The 22 themes and My brand.
List<String> themeKeys(Map<String, dynamic> catalog) => [for (final t in catalog['themes'] as List) (t as Map)['key'] as String, 'my-brand'];

/// A My brand kit as the Meet Hour Studio download writes it (KIT_BRAND_*).
const brandName = 'Acme Health';

String _mixDark(String hex) {
  final n = int.parse(hex.substring(1, 7), radix: 16);
  String c(int v) => (v * 0.45).round().toRadixString(16).padLeft(2, '0');
  return '#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}';
}

/// The theme as the server resolves it (src/kit.js theme()).
Map<String, dynamic> themeFor(Map<String, dynamic> catalog, String key) {
  final themes = [for (final t in catalog['themes'] as List) Map<String, dynamic>.from(t as Map)];
  if (key != 'my-brand') return themes.firstWhere((t) => t['key'] == key);
  final base = themes.firstWhere((t) => t['key'] == 'corporate');
  const primary = '#1f6feb';
  return {
    ...base,
    'key': 'my-brand',
    'name': brandName,
    'colors': {'primary': primary, 'primary_hover': primary, 'dark': _mixDark(primary), 'accent': '#f59e0b', 'on_primary': '#ffffff'},
    'logo': null,
  };
}

/// GET /api/kit/config for a theme and use case (src/api.js), demo mode and test payments unless said otherwise.
Map<String, dynamic> configFor(
  Map<String, dynamic> catalog, {
  String theme = 'clinic',
  String useCase = 'telehealth',
  String mode = 'demo',
  String provider = 'test',
}) {
  final t = themeFor(catalog, theme);
  final u = Map<String, dynamic>.from((catalog['useCases'] as Map)[useCase] as Map);
  final payment = u['payment'] as Map?;
  final products = (u['products'] as List?) ?? const [];
  return {
    'mode': mode,
    'appName': t['name'],
    'theme': {...t, 'photoUrl': 'http://kit.test/${t['photo']}'},
    'useCase': u,
    'brand': theme == 'my-brand' ? {'name': t['name'], 'logo': null, 'colors': t['colors']} : null,
    'conference': {'domain': 'meethour.io'},
    'hostCodeHint': mode == 'demo' ? 'demo' : null,
    'timezone': 'UTC',
    'payments': payment == null
        ? null
        : {
            'provider': provider,
            'mode': payment['mode'],
            'price': payment['mode'] == 'booking' ? payment['price'] : null,
            'currency': payment['currency'] ?? (products.isEmpty ? 'USD' : (products.first as Map)['currency']) ?? 'USD',
            'label': payment['label'],
          },
  };
}

class Call {
  Call(this.request, this.body);
  final http.BaseRequest request;
  final Map<String, dynamic> body;
  String get method => request.method;
  String get path => request.url.path;
  String? header(String name) => request.headers[name];
}

typedef Handler = Object? Function(Call call);

/// A kit server: `'GET /api/kit/config': (call) => {...}`. A handler returns a JSON map (200) or a (status, json)
/// record. Unknown routes answer 404 like the kit API.
class FakeServer {
  FakeServer(this.routes);

  final Map<String, Handler> routes;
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

String _iso(DateTime t) => t.toUtc().toIso8601String();

/// A kit server for one use case: sample sessions and slots, booking b_1 (unpaid when the use case sells bookings, waiting
/// when it admits), its products and orders, the host's overview and the joins. The host is signed in with "demo".
FakeServer kitServer(Map<String, dynamic> catalog, Map<String, dynamic> config, {bool signedIn = true, String? paymentStatus}) {
  final u = config['useCase'] as Map<String, dynamic>;
  final payment = u['payment'] as Map?;
  final sellsBookings = payment?['mode'] == 'booking';
  final sellsProducts = payment?['mode'] == 'products';
  final session = u['session'] as Map;
  final start = DateTime.now().add(const Duration(minutes: 30));
  var host = signedIn;
  var paid = paymentStatus ?? (sellsBookings ? 'unpaid' : 'none');
  Map<String, dynamic> sessionJson(String id, {int seatsLeft = 5, String status = 'scheduled'}) => {
    'id': id,
    'title': '${u['shortName']} ${session['noun']}',
    'kind': u['flow'],
    'startsAt': _iso(start),
    'durationMin': session['durationMin'],
    'capacity': session['capacity'],
    'seatsLeft': seatsLeft,
    'status': status,
    'hasMeeting': true,
  };
  Map<String, dynamic> booking(String id, String name, {String? payment, String? status}) => {
    'id': id,
    'sessionId': 's_1',
    'name': name,
    'email': '${name.split(' ').first.toLowerCase()}@example.com',
    'notes': '',
    'status': status ?? (u['admit'] == true ? 'waiting' : 'booked'),
    'paymentStatus': payment ?? paid,
    if (sellsBookings) 'amount': (config['payments'] as Map)['price'],
    if (sellsBookings) 'currency': (config['payments'] as Map)['currency'],
    'createdAt': _iso(DateTime.now()),
    'updatedAt': _iso(DateTime.now()),
  };
  final products = [
    for (final p in (u['products'] as List? ?? const [])) {...Map<String, dynamic>.from(p as Map), 'imageUrl': p['image'] ?? ''}..remove('image'),
  ];
  Map<String, dynamic> order(String id, String status, {int quantity = 2}) {
    final product = products.isEmpty ? {'id': 'p_1', 'name': 'Item', 'price': 1000, 'currency': 'USD'} : products.first;
    return {
      'id': id,
      'productId': product['id'],
      'productName': product['name'],
      'quantity': quantity,
      'amount': (product['price'] as num).toInt() * quantity,
      'currency': product['currency'] ?? 'USD',
      'buyerName': 'Priya Nair',
      'buyerEmail': 'priya@example.com',
      'status': status,
      'createdAt': _iso(DateTime.now()),
      'paidAt': null,
    };
  }

  Map<String, dynamic> join(String role) => {
    'join': {
      'domain': 'meethour.io',
      'meetingId': 'MHR1',
      'jwt': 'jwt-$role',
      'passcode': 'p',
      'apiKey': 'key',
      'displayName': role == 'observer'
          ? 'Quality reviewer (observer)'
          : role == 'host'
          ? u['hostLabel']
          : 'Jordan Reyes',
      'role': role,
      'demo': config['mode'] == 'demo',
      if (role == 'observer') 'observerVisible': config['mode'] == 'demo',
      'expiresAt': _iso(DateTime.now().add(const Duration(minutes: 10))),
      'scriptUrl': 'https://api.meethour.io/libs/v2.4.6/external_api.min.js',
      'apiBase': 'https://api.meethour.io',
      'conference': {
        'toolbar': role == 'observer' ? ['closedcaptions', 'hangup', 'tileview'] : ['microphone', 'camera', 'hangup'],
        'config': {'prejoinPageEnabled': true},
        'featureFlags': {'invite.enabled': false},
      },
    },
  };
  (int, Map<String, dynamic>) signedOut() => (401, {'error': 'host_auth', 'message': 'Sign in with the host code.'});
  final conference = catalog['conference'] as Map;
  final preset = u['conference'] as Map;
  final day = DateTime.now();
  return FakeServer({
    'GET /api/kit/config': (_) => config,
    'GET /api/kit/slots': (c) => {
      'date': c.request.url.queryParameters['date'],
      'timezone': 'UTC',
      'slots': [
        for (var i = 0; i < 16; i++) {'startsAt': _iso(DateTime.utc(day.year, day.month, day.day, 9 + i ~/ 2, i.isOdd ? 30 : 0)), 'available': i != 1},
      ],
    },
    'GET /api/kit/sessions': (_) => {
      'sessions': [sessionJson('s_1'), sessionJson('s_2', seatsLeft: 0)],
    },
    'POST /api/kit/bookings': (c) => (201, {'booking': booking('b_2', '${c.body['name']}'), 'session': sessionJson('s_1'), 'guestToken': 'tok_2'}),
    'GET /api/kit/bookings/b_1': (_) => {'booking': booking('b_1', 'Jordan Reyes'), 'session': sessionJson('s_1')},
    'POST /api/kit/bookings/b_1/checkin': (_) => {'booking': booking('b_1', 'Jordan Reyes', status: 'waiting')},
    'POST /api/kit/bookings/b_1/pay': (_) {
      paid = 'paid';
      return {'booking': booking('b_1', 'Jordan Reyes')};
    },
    'POST /api/kit/bookings/b_1/join': (_) => paid == 'unpaid' ? (402, {'error': 'payment_required', 'message': 'Please pay to join.'}) : join('guest'),
    'GET /api/kit/products': (_) => {'products': products},
    'POST /api/kit/orders': (c) => (201, {'order': order('o_9', 'paid', quantity: int.tryParse('${c.body['quantity']}') ?? 1), 'orderToken': 'ot_9'}),
    'GET /api/kit/orders/o_1': (_) => {'order': order('o_1', 'paid')},
    'GET /api/kit/orders/o_9': (_) => {'order': order('o_9', 'paid', quantity: 1)},
    'POST /api/kit/host/login': (c) {
      if (c.body['code'] != 'demo') return (401, {'error': 'host_auth', 'message': 'That host code is not right.'});
      host = true;
      return {'ok': true};
    },
    'POST /api/kit/host/logout': (_) {
      host = false;
      return {'ok': true};
    },
    'GET /api/kit/host/overview': (_) => !host
        ? signedOut()
        : {
            'waiting': u['admit'] == true
                ? [
                    {'booking': booking('b_1', 'Jordan Reyes'), 'session': sessionJson('s_1')},
                  ]
                : <Object>[],
            'upcoming': [
              {
                'session': sessionJson('s_1', status: 'live'),
                'bookings': [
                  booking('b_1', 'Jordan Reyes', payment: sellsBookings ? 'paid' : 'none'),
                  booking('b_3', 'Sam Okafor', payment: sellsBookings ? 'unpaid' : 'none'),
                ],
              },
            ],
            'events': [
              {'id': 'e_1', 'type': 'test', 'meetingId': '', 'receivedAt': _iso(DateTime.now()), 'verified': true, 'data': {}},
            ],
            'orders': sellsProducts ? [order('o_1', 'paid'), order('o_2', 'unpaid')] : <Object>[],
            'mode': config['mode'],
          },
    'POST /api/kit/host/bookings/b_1/admit': (_) => host ? {'booking': booking('b_1', 'Jordan Reyes', status: 'admitted')} : signedOut(),
    'POST /api/kit/host/sessions': (c) => host ? (201, {'session': sessionJson('s_9')}) : signedOut(),
    'POST /api/kit/host/sessions/s_1/join': (_) => host ? join('host') : signedOut(),
    'POST /api/kit/host/sessions/s_1/observe': (_) => !host
        ? signedOut()
        : u['observer'] == true
        ? join('observer')
        : (404, {'error': 'not_found', 'message': 'No silent observer for this use case.'}),
    'GET /api/kit/host/contacts': (_) => host
        ? {
            'contacts': [
              {'id': 'c_1', 'name': 'Priya Nair', 'email': 'priya@example.com'},
            ],
          }
        : signedOut(),
    'GET /api/kit/host/recordings': (_) => host ? {'recordings': <Object>[]} : signedOut(),
    'POST /api/kit/host/webhook-test': (_) => host
        ? {
            'event': {'id': 'e_2', 'type': 'test', 'meetingId': '', 'receivedAt': _iso(DateTime.now()), 'verified': true},
          }
        : signedOut(),
    'GET /api/kit/host/conference': (_) => host
        ? {
            'settings': {
              'toolbar': preset['toolbar'],
              'ui': preset['ui'],
              'config': preset['config'],
              'meetingOptions': preset['meeting_options'],
              'themeColors': true,
              'configSource': 'kit',
            },
            'toolbar': conference['toolbar'],
            'configOptions': conference['configOptions'],
            'mode': config['mode'],
          }
        : signedOut(),
    'POST /api/kit/host/conference': (c) => host
        ? {
            'settings': {
              'toolbar': c.body['toolbar'],
              'ui': preset['ui'],
              'config': c.body['config'],
              'meetingOptions': preset['meeting_options'],
              'themeColors': c.body['themeColors'],
              'configSource': c.body['configSource'],
            },
          }
        : signedOut(),
    'POST /api/kit/host/conference/reset': (_) => host
        ? {
            'settings': {
              'toolbar': preset['toolbar'],
              'ui': preset['ui'],
              'config': preset['config'],
              'meetingOptions': preset['meeting_options'],
              'themeColors': true,
              'configSource': 'kit',
            },
          }
        : signedOut(),
  });
}

/// Let the fake server's answers arrive and the pages draw them.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 5; i++) {
    await tester.pump(const Duration(milliseconds: 40));
  }
}

/// The whole app at [path], [size] wide (logical pixels), light or dark (the browser's setting).
Future<void> pumpPage(
  WidgetTester tester,
  FakeServer server,
  String path, {
  Size size = const Size(1280, 900),
  Brightness brightness = Brightness.light,
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  tester.platformDispatcher.platformBrightnessTestValue = brightness;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
  await tester.pumpWidget(KitWebApp(key: UniqueKey(), api: server.api(), initial: Uri.parse(path)));
  await settle(tester);
}

/// A fresh browser: no saved bookings, orders or scheme.
void resetBrowser() {
  browser.settings.clear();
  browser.visited.clear();
  browser.pageUrl = 'http://kit.test/';
}

/// The address the app shows now.
Uri currentLocation(WidgetTester tester) => ((tester.widget(find.byWidgetPredicate((w) => w is Router)) as Router).routerDelegate as KitRouter).uri;
