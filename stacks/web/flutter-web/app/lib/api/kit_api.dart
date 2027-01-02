// The kit API client (contract/kit-api.md 1.1), called from the page on the same origin (no CORS). Guest calls send
// the booking's secret in X-Booking-Token, order calls the order's secret in X-Order-Token. Host calls carry nothing:
// POST /api/kit/host/login sets an httpOnly cookie that the browser sends with every same-origin request, so the page
// never holds the host code or a host token. Errors come back as KitApiException (the server's { error, message }) or
// KitUnreachable (no answer at all).
import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

/// The kit server answered with an error: `{ "error": "<code>", "message": "<human text>" }`.
class KitApiException implements Exception {
  const KitApiException({required this.code, required this.message, required this.status, this.body = const {}});

  final String code;
  final String message;
  final int status;
  final Map<String, dynamic> body;

  bool get isHostAuth => status == 401 || code == 'host_auth';

  @override
  String toString() => message;
}

/// No answer from the kit server.
class KitUnreachable implements Exception {
  const KitUnreachable(this.url, [this.cause]);

  final Uri url;
  final Object? cause;

  @override
  String toString() => 'The kit server did not answer (${url.path}). Check that it is running, then try again.';
}

class KitApi {
  KitApi(String baseUrl, {http.Client? client, this.timeout = const Duration(seconds: 20)})
    : baseUrl = baseUrl.replaceFirst(RegExp(r'/+$'), ''),
      _client = client ?? http.Client();

  /// The page's own origin, e.g. http://localhost:8080 (no trailing slash).
  final String baseUrl;
  final Duration timeout;
  final http.Client _client;

  Uri uri(String path, [Map<String, String>? query]) {
    final u = Uri.parse('$baseUrl$path');
    return query == null || query.isEmpty ? u : u.replace(queryParameters: {...u.queryParameters, ...query});
  }

  Future<Map<String, dynamic>> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? query,
    String? bookingToken,
    String? orderToken,
  }) async {
    final url = uri(path, query);
    final req = http.Request(method, url)
      ..headers.addAll({'Accept': 'application/json', 'Content-Type': 'application/json', 'X-Booking-Token': ?bookingToken, 'X-Order-Token': ?orderToken});
    if (body != null) {
      req.body = jsonEncode(body);
    } else if (method == 'POST') {
      req.body = '{}';
    }
    http.Response res;
    try {
      res = await http.Response.fromStream(await _client.send(req).timeout(timeout));
    } on http.ClientException catch (e) {
      throw KitUnreachable(url, e);
    } on TimeoutException catch (e) {
      throw KitUnreachable(url, e);
    }
    Object? decoded;
    try {
      decoded = res.body.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    } on FormatException {
      decoded = null;
    }
    final json = asMap(decoded);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw KitApiException(
        code: json['error']?.toString() ?? 'http_${res.statusCode}',
        message: json['message']?.toString() ?? 'Request failed (${res.statusCode})',
        status: res.statusCode,
        body: json,
      );
    }
    return json;
  }

  // ---- Public --------------------------------------------------------------------------------------------------

  Future<ServerConfig> config() async => ServerConfig.fromJson(await request('GET', '/api/kit/config'));

  Future<SlotDay> slots(String date) async => SlotDay.fromJson(await request('GET', '/api/kit/slots', query: {'date': date}));

  Future<List<Session>> sessions() async => [for (final s in asMaps((await request('GET', '/api/kit/sessions'))['sessions'])) Session.fromJson(s)];

  Future<BookingResult> createBooking({required String name, String email = '', String notes = '', String? startsAt, String? sessionId}) async =>
      BookingResult.fromJson(
        await request('POST', '/api/kit/bookings', body: {'name': name, 'email': email, 'notes': notes, 'startsAt': ?startsAt, 'sessionId': ?sessionId}),
      );

  Future<BookingView> booking(String id, String token) async =>
      BookingView.fromJson(await request('GET', '/api/kit/bookings/${Uri.encodeComponent(id)}', bookingToken: token));

  Future<void> checkin(String id, String token) => request('POST', '/api/kit/bookings/${Uri.encodeComponent(id)}/checkin', bookingToken: token);

  /// 409 not_admitted / too_early and 402 payment_required come back as KitApiException.
  Future<JoinInfo> join(String id, String token) async =>
      JoinInfo.fromJson(asMap((await request('POST', '/api/kit/bookings/${Uri.encodeComponent(id)}/join', bookingToken: token))['join']));

  /// Test payments answer the booking paid at once; Stripe answers a checkoutUrl to go to.
  Future<PayResult> pay(String id, String token, {String? returnUrl}) async =>
      PayResult.fromJson(await request('POST', '/api/kit/bookings/${Uri.encodeComponent(id)}/pay', bookingToken: token, body: {'returnUrl': ?returnUrl}));

  Future<List<Product>> products() async => [for (final p in asMaps((await request('GET', '/api/kit/products'))['products'])) Product.fromJson(p)];

  /// Test payments answer the order paid at once; Stripe answers a checkoutUrl.
  Future<OrderResult> createOrder({required String productId, int quantity = 1, required String name, required String email, String? returnUrl}) async =>
      OrderResult.fromJson(
        await request('POST', '/api/kit/orders', body: {'productId': productId, 'quantity': quantity, 'name': name, 'email': email, 'returnUrl': ?returnUrl}),
      );

  Future<Order> order(String id, String orderToken) async =>
      Order.fromJson(asMap((await request('GET', '/api/kit/orders/${Uri.encodeComponent(id)}', orderToken: orderToken))['order']));

  // ---- Host (the kit_host cookie) ------------------------------------------------------------------------------

  Future<void> hostLogin(String code) => request('POST', '/api/kit/host/login', body: {'code': code});

  Future<void> hostLogout() => request('POST', '/api/kit/host/logout');

  Future<HostOverview> overview() async => HostOverview.fromJson(await request('GET', '/api/kit/host/overview'));

  Future<void> createSession({required String title, required String startsAt, required int durationMin, required int capacity}) =>
      request('POST', '/api/kit/host/sessions', body: {'title': title, 'startsAt': startsAt, 'durationMin': durationMin, 'capacity': capacity});

  Future<void> admit(String bookingId) => request('POST', '/api/kit/host/bookings/${Uri.encodeComponent(bookingId)}/admit');

  Future<JoinInfo> hostJoin(String sessionId, {String? name}) async =>
      JoinInfo.fromJson(asMap((await request('POST', '/api/kit/host/sessions/${Uri.encodeComponent(sessionId)}/join', body: {'name': ?name}))['join']));

  /// Silent observer (use cases with observer): a join with role observer.
  Future<JoinInfo> observe(String sessionId) async =>
      JoinInfo.fromJson(asMap((await request('POST', '/api/kit/host/sessions/${Uri.encodeComponent(sessionId)}/observe', body: {}))['join']));

  Future<List<Contact>> contacts() async => [for (final c in asMaps((await request('GET', '/api/kit/host/contacts'))['contacts'])) Contact.fromJson(c)];

  Future<List<Recording>> recordings() async => [
    for (final r in asMaps((await request('GET', '/api/kit/host/recordings'))['recordings'])) Recording.fromJson(r),
  ];

  Future<void> webhookTest() => request('POST', '/api/kit/host/webhook-test');

  Future<ConferenceData> conference() async => ConferenceData.fromJson(await request('GET', '/api/kit/host/conference'));

  Future<ConferenceSettings> saveConference(ConferenceSettings settings) async =>
      ConferenceSettings.fromJson(asMap((await request('POST', '/api/kit/host/conference', body: settings.toChoice()))['settings']));

  Future<ConferenceSettings> resetConference() async =>
      ConferenceSettings.fromJson(asMap((await request('POST', '/api/kit/host/conference/reset'))['settings']));
}
