// The kit API client (contract/kit-api.md 1.1). Guest calls send the booking's secret in X-Booking-Token, order calls
// the order's secret in X-Order-Token; host calls send the host code in X-Host-Code. Errors come back as KitApiException (the server's { error, message }) or
// KitUnreachable (no answer at all: the server is not running, or the address is wrong).
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'models.dart';

/// The kit server answered with an error: `{ "error": "<code>", "message": "<human text>" }`.
class KitApiException implements Exception {
  const KitApiException({required this.code, required this.message, required this.status, this.body = const {}, this.url});

  final String code;
  final String message;
  final int status;
  final Map<String, dynamic> body;
  final Uri? url;

  /// Demo mode, and the Meet Hour portal's demo meetings are not reachable (503).
  bool get isDemoUnavailable => code == 'demo_unavailable';
  bool get isHostAuth => status == 401 || code == 'host_auth';
  bool get isNotAdmitted => code == 'not_admitted';
  bool get isTooEarly => code == 'too_early';

  /// 402: the booking is not paid yet (paid bookings).
  bool get isPaymentRequired => code == 'payment_required';

  /// 402: live mode needs a Meet Hour plan the account does not have (`plan`: webinar, developer).
  bool get isPlanRequired => code == 'plan_required';

  /// The plan [isPlanRequired] names.
  String? get plan => body['plan']?.toString();

  @override
  String toString() => 'KitApiException($status $code: $message)';
}

/// No answer from the kit server.
class KitUnreachable implements Exception {
  const KitUnreachable(this.url, [this.cause]);

  final Uri url;
  final Object? cause;

  /// The server's address, e.g. http://localhost:3000.
  String get origin => url.hasPort ? '${url.scheme}://${url.host}:${url.port}' : '${url.scheme}://${url.host}';

  /// What the phone said, in short (connection refused, host lookup failed, insecure http not allowed ...).
  String get reason {
    final c = cause;
    final text = switch (c) {
      SocketException(:final message, :final osError) => osError?.message.isNotEmpty == true ? osError!.message : message,
      http.ClientException(:final message) => message,
      TimeoutException() => 'No answer within the time limit.',
      StateError(:final message) => message,
      null => '',
      _ => c.toString(),
    };
    return text.trim();
  }

  @override
  String toString() => 'KitUnreachable($url: $cause)';
}

class KitApi {
  KitApi(String baseUrl, {http.Client? client, this.timeout = const Duration(seconds: 20), this.hostCode})
      : baseUrl = baseUrl.replaceFirst(RegExp(r'/+$'), ''),
        _client = client ?? http.Client();

  /// e.g. http://localhost:3000 (no trailing slash).
  final String baseUrl;
  final Duration timeout;
  final http.Client _client;

  /// The host code, sent as X-Host-Code on host calls.
  String? hostCode;

  Uri uri(String path, [Map<String, String>? query]) {
    final u = Uri.parse('$baseUrl$path');
    return query == null || query.isEmpty ? u : u.replace(queryParameters: {...u.queryParameters, ...query});
  }

  /// Absolute URL of a file on the kit's web server (theme photos: `themes/clinic.jpg`).
  String fileUrl(String path) {
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    return '$baseUrl/${path.replaceFirst(RegExp(r'^/+'), '')}';
  }

  Map<String, String> headers({String? bookingToken, String? orderToken, bool host = false, bool json = false}) => {
        'Accept': 'application/json',
        if (json) 'Content-Type': 'application/json',
        'X-Booking-Token': ?bookingToken,
        'X-Order-Token': ?orderToken,
        if (host && hostCode != null) 'X-Host-Code': hostCode!,
      };

  Future<Map<String, dynamic>> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? query,
    String? bookingToken,
    String? orderToken,
    bool host = false,
  }) async {
    final url = uri(path, query);
    final req = http.Request(method, url)
      ..headers.addAll(headers(bookingToken: bookingToken, orderToken: orderToken, host: host, json: body != null || method == 'POST'));
    if (body != null) {
      req.body = jsonEncode(body);
    } else if (method == 'POST') {
      req.body = '{}';
    }
    http.Response res;
    try {
      res = await http.Response.fromStream(await _client.send(req).timeout(timeout));
    } on SocketException catch (e) {
      throw KitUnreachable(url, e);
    } on http.ClientException catch (e) {
      throw KitUnreachable(url, e);
    } on TimeoutException catch (e) {
      throw KitUnreachable(url, e);
    } on HandshakeException catch (e) {
      throw KitUnreachable(url, e);
    } on StateError catch (e) {
      // e.g. "Insecure HTTP is not allowed by platform": plain http to an address the app does not allow.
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
      final code = json['error']?.toString();
      throw KitApiException(
        code: code ?? 'http_${res.statusCode}',
        message: json['message']?.toString() ??
            (decoded == null && res.statusCode == 404
                ? 'This address does not answer like a Meet Hour kit server (404). Check the kit API URL.'
                : 'Request failed (${res.statusCode}).'),
        status: res.statusCode,
        body: json,
        url: url,
      );
    }
    if (decoded is! Map) {
      throw KitApiException(
        code: 'bad_response',
        message: 'The kit server sent something that is not JSON. Is ${url.origin} the kit\'s web app?',
        status: res.statusCode,
        url: url,
      );
    }
    return json;
  }

  // ---- Public --------------------------------------------------------------------------------------------------

  Future<Map<String, dynamic>> health() => request('GET', '/api/kit/health');

  Future<ServerConfig> config() async => ServerConfig.fromJson(await request('GET', '/api/kit/config'));

  Future<SlotDay> slots(String date) async => SlotDay.fromJson(await request('GET', '/api/kit/slots', query: {'date': date}));

  Future<List<Session>> sessions() async =>
      [for (final s in asMaps((await request('GET', '/api/kit/sessions'))['sessions'])) Session.fromJson(s)];

  Future<BookingResult> createBooking({required String name, String email = '', String notes = '', String? startsAt, String? sessionId}) async =>
      BookingResult.fromJson(await request('POST', '/api/kit/bookings', body: {
        'name': name,
        'email': email,
        'notes': notes,
        'startsAt': ?startsAt,
        'sessionId': ?sessionId,
      }));

  Future<BookingView> booking(String id, String token) async =>
      BookingView.fromJson(await request('GET', '/api/kit/bookings/${Uri.encodeComponent(id)}', bookingToken: token));

  Future<Booking> checkin(String id, String token) async =>
      Booking.fromJson(asMap((await request('POST', '/api/kit/bookings/${Uri.encodeComponent(id)}/checkin', bookingToken: token))['booking']));

  /// Joining a paid booking that is not paid yet throws KitApiException.isPaymentRequired (402).
  Future<JoinInfo> join(String id, String token) async =>
      JoinInfo.fromJson(asMap((await request('POST', '/api/kit/bookings/${Uri.encodeComponent(id)}/join', bookingToken: token))['join']));

  // ---- Payments and orders (paid bookings, live shopping, fundraising) -----------------------------------------

  /// Pays a booking: test payments answer it paid at once; Stripe answers a checkoutUrl to open in the browser.
  Future<PayResult> pay(String id, String token, {String? returnUrl}) async => PayResult.fromJson(await request(
        'POST',
        '/api/kit/bookings/${Uri.encodeComponent(id)}/pay',
        bookingToken: token,
        body: {'returnUrl': ?returnUrl},
      ));

  Future<List<Product>> products() async =>
      [for (final p in asMaps((await request('GET', '/api/kit/products'))['products'])) Product.fromJson(p)];

  /// Buys a product: test payments answer the order paid at once; Stripe answers a checkoutUrl.
  Future<OrderResult> createOrder({required String productId, int quantity = 1, required String name, required String email, String? returnUrl}) async =>
      OrderResult.fromJson(await request('POST', '/api/kit/orders', body: {
        'productId': productId,
        'quantity': quantity,
        'name': name,
        'email': email,
        'returnUrl': ?returnUrl,
      }));

  Future<Order> order(String id, String orderToken) async =>
      Order.fromJson(asMap((await request('GET', '/api/kit/orders/${Uri.encodeComponent(id)}', orderToken: orderToken))['order']));

  // ---- Host ----------------------------------------------------------------------------------------------------

  /// Checks a host code; the app then sends it as X-Host-Code.
  Future<void> hostLogin(String code) async {
    await request('POST', '/api/kit/host/login', body: {'code': code});
    hostCode = code;
  }

  Future<HostOverview> overview() async => HostOverview.fromJson(await request('GET', '/api/kit/host/overview', host: true));

  Future<Session> createSession({required String title, required DateTime startsAt, required int durationMin, required int capacity}) async =>
      Session.fromJson(asMap((await request('POST', '/api/kit/host/sessions', host: true, body: {
        'title': title,
        'startsAt': startsAt.toUtc().toIso8601String(),
        'durationMin': durationMin,
        'capacity': capacity,
      }))['session']));

  Future<Booking> admit(String bookingId) async =>
      Booking.fromJson(asMap((await request('POST', '/api/kit/host/bookings/${Uri.encodeComponent(bookingId)}/admit', host: true))['booking']));

  Future<JoinInfo> hostJoin(String sessionId, {String? name}) async => JoinInfo.fromJson(asMap((await request(
        'POST',
        '/api/kit/host/sessions/${Uri.encodeComponent(sessionId)}/join',
        host: true,
        body: {'name': ?name},
      ))['join']));

  /// Silent observer (use cases with observer): a join with role observer.
  Future<JoinInfo> observe(String sessionId, {String? name}) async => JoinInfo.fromJson(asMap((await request(
        'POST',
        '/api/kit/host/sessions/${Uri.encodeComponent(sessionId)}/observe',
        host: true,
        body: {'name': ?name},
      ))['join']));

  Future<List<Contact>> contacts() async =>
      [for (final c in asMaps((await request('GET', '/api/kit/host/contacts', host: true))['contacts'])) Contact.fromJson(c)];

  Future<List<Recording>> recordings() async =>
      [for (final r in asMaps((await request('GET', '/api/kit/host/recordings', host: true))['recordings'])) Recording.fromJson(r)];

  Future<WebhookEvent?> webhookTest() async {
    final e = (await request('POST', '/api/kit/host/webhook-test', host: true))['event'];
    return e is Map ? WebhookEvent.fromJson(asMap(e)) : null;
  }

  Future<ConferenceData> conference() async => ConferenceData.fromJson(await request('GET', '/api/kit/host/conference', host: true));

  Future<ConferenceSettings> saveConference(ConferenceSettings settings) async =>
      ConferenceSettings.fromJson(asMap((await request('POST', '/api/kit/host/conference', host: true, body: settings.toChoice()))['settings']));

  Future<ConferenceSettings> resetConference() async =>
      ConferenceSettings.fromJson(asMap((await request('POST', '/api/kit/host/conference/reset', host: true))['settings']));

  void close() => _client.close();
}
