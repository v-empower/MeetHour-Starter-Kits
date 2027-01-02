// Objects of the kit API (contract/kit-api.md in the starter kits repository), read the same way as in the Flutter
// mobile app.
import '../kit/catalog.dart';

Map<String, dynamic> asMap(Object? v) => v is Map ? v.map((k, val) => MapEntry(k.toString(), val)) : <String, dynamic>{};

List<Map<String, dynamic>> asMaps(Object? v) => v is List ? [for (final e in v) asMap(e)] : const [];

String _s(Object? v, [String fallback = '']) => v == null ? fallback : v.toString();

int _i(Object? v, [int fallback = 0]) => v is num ? v.toInt() : int.tryParse('$v') ?? fallback;

DateTime _time(Object? v) => DateTime.tryParse(_s(v))?.toLocal() ?? DateTime.fromMillisecondsSinceEpoch(0);

/// One meeting: a booked slot, a class, a webinar, a queue call.
class Session {
  const Session({
    required this.id,
    required this.title,
    required this.kind,
    required this.startsAt,
    required this.durationMin,
    required this.capacity,
    required this.seatsLeft,
    required this.status,
    required this.hasMeeting,
  });

  final String id;
  final String title;
  final String kind;
  final DateTime startsAt;
  final int durationMin;
  final int capacity;
  final int seatsLeft;

  /// scheduled | live | ended
  final String status;
  final bool hasMeeting;

  bool get isLive => status == 'live';

  factory Session.fromJson(Map<String, dynamic> j) => Session(
    id: _s(j['id']),
    title: _s(j['title']),
    kind: _s(j['kind']),
    startsAt: _time(j['startsAt']),
    durationMin: _i(j['durationMin'], 30),
    capacity: _i(j['capacity'], 1),
    seatsLeft: _i(j['seatsLeft']),
    status: _s(j['status'], 'scheduled'),
    hasMeeting: j['hasMeeting'] == true,
  );
}

/// One guest's place in a session.
class Booking {
  const Booking({
    required this.id,
    required this.sessionId,
    required this.name,
    required this.email,
    required this.notes,
    required this.status,
    this.paymentStatus = 'none',
    this.amount = 0,
    this.currency = 'USD',
  });

  final String id;
  final String sessionId;
  final String name;
  final String email;
  final String notes;

  /// booked | waiting | admitted | joined | left | cancelled
  final String status;

  /// none (the use case takes no payments) | unpaid | paid
  final String paymentStatus;

  /// In minor units (cents), with [currency] (USD).
  final int amount;
  final String currency;

  bool get isWaiting => status == 'waiting';
  bool get isLetIn => status == 'admitted' || status == 'joined';

  /// A paid booking that is not paid yet: joining answers 402 payment_required until it is.
  bool get needsPayment => paymentStatus == 'unpaid';
  bool get isPaid => paymentStatus == 'paid';

  factory Booking.fromJson(Map<String, dynamic> j) => Booking(
    id: _s(j['id']),
    sessionId: _s(j['sessionId']),
    name: _s(j['name']),
    email: _s(j['email']),
    notes: _s(j['notes']),
    status: _s(j['status'], 'booked'),
    paymentStatus: _s(j['paymentStatus'], 'none'),
    amount: _i(j['amount']),
    currency: _s(j['currency'], 'USD'),
  );
}

class Slot {
  const Slot({required this.startsAt, required this.startsAtRaw, required this.available});

  final DateTime startsAt;

  /// The exact ISO string the server sent: booking sends it back unchanged.
  final String startsAtRaw;
  final bool available;

  factory Slot.fromJson(Map<String, dynamic> j) => Slot(startsAt: _time(j['startsAt']), startsAtRaw: _s(j['startsAt']), available: j['available'] == true);
}

class SlotDay {
  const SlotDay({required this.date, required this.timezone, required this.slots});

  final String date;
  final String timezone;
  final List<Slot> slots;

  factory SlotDay.fromJson(Map<String, dynamic> j) =>
      SlotDay(date: _s(j['date']), timezone: _s(j['timezone'], 'UTC'), slots: [for (final s in asMaps(j['slots'])) Slot.fromJson(s)]);
}

/// POST /api/kit/bookings
class BookingResult {
  const BookingResult({required this.booking, required this.session, required this.guestToken});

  final Booking booking;
  final Session session;
  final String guestToken;

  factory BookingResult.fromJson(Map<String, dynamic> j) =>
      BookingResult(booking: Booking.fromJson(asMap(j['booking'])), session: Session.fromJson(asMap(j['session'])), guestToken: _s(j['guestToken']));
}

/// GET /api/kit/bookings/{id}
class BookingView {
  const BookingView({required this.booking, required this.session});

  final Booking booking;
  final Session session;

  factory BookingView.fromJson(Map<String, dynamic> j) =>
      BookingView(booking: Booking.fromJson(asMap(j['booking'])), session: Session.fromJson(asMap(j['session'])));
}

/// The meeting's look and behaviour for the SDKs (every join answer has it).
class JoinConference {
  const JoinConference({required this.toolbar, required this.config, required this.featureFlags});

  final List<String> toolbar;
  final Map<String, dynamic> config;
  final Map<String, bool> featureFlags;

  factory JoinConference.fromJson(Map<String, dynamic> j) => JoinConference(
    toolbar: j['toolbar'] is List ? [for (final v in j['toolbar'] as List) v.toString()] : const [],
    config: asMap(j['config']),
    featureFlags: {
      for (final e in asMap(j['featureFlags']).entries)
        if (e.value is bool) e.key: e.value as bool,
    },
  );
}

/// What the Meet Hour SDKs need to join.
class JoinInfo {
  const JoinInfo({
    required this.domain,
    required this.meetingId,
    required this.jwt,
    required this.passcode,
    required this.displayName,
    required this.role,
    required this.demo,
    required this.conference,
    this.apiKey = '',
    this.scriptUrl = defaultScriptUrl,
    this.expiresAt,
    this.observerVisible = false,
  });

  /// The Meet Hour External API script of MEETHOUR_SDK_RELEASE v2.4.6 (the server always sends its own).
  static const defaultScriptUrl = 'https://api.meethour.io/libs/v2.4.6/external_api.min.js';

  final String domain;
  final String meetingId;
  final String jwt;
  final String passcode;
  final String apiKey;

  /// The Meet Hour External API script the web page embeds the meeting with.
  final String scriptUrl;
  final String displayName;

  /// host | guest | observer
  final String role;
  final bool demo;
  final DateTime? expiresAt;
  final JoinConference conference;

  /// A silent observer whom the others can see anyway (demo mode: the demo token has no ghost mode).
  final bool observerVisible;

  bool get isHost => role == 'host';
  bool get isObserver => role == 'observer';

  factory JoinInfo.fromJson(Map<String, dynamic> j) => JoinInfo(
    domain: _s(j['domain'], 'meethour.io'),
    meetingId: _s(j['meetingId']),
    jwt: _s(j['jwt']),
    passcode: _s(j['passcode']),
    apiKey: _s(j['apiKey']),
    scriptUrl: _s(j['scriptUrl'], defaultScriptUrl),
    displayName: _s(j['displayName']),
    role: _s(j['role'], 'guest'),
    demo: j['demo'] == true,
    expiresAt: j['expiresAt'] == null ? null : DateTime.tryParse(_s(j['expiresAt']))?.toLocal(),
    conference: JoinConference.fromJson(asMap(j['conference'])),
    observerVisible: j['observerVisible'] == true,
  );
}

/// Something the kit sells (live shopping) or a gift (fundraising): GET /api/kit/products.
class Product {
  const Product({required this.id, required this.name, required this.description, required this.price, required this.currency, this.imageUrl = ''});

  final String id;
  final String name;
  final String description;

  /// In minor units (cents).
  final int price;
  final String currency;
  final String imageUrl;

  factory Product.fromJson(Map<String, dynamic> j) => Product(
    id: _s(j['id']),
    name: _s(j['name']),
    description: _s(j['description']),
    price: _i(j['price']),
    currency: _s(j['currency'], 'USD'),
    imageUrl: _s(j['imageUrl'], _s(j['image'])),
  );
}

/// One purchase of a product.
class Order {
  const Order({
    required this.id,
    required this.productId,
    required this.productName,
    required this.quantity,
    required this.amount,
    required this.currency,
    required this.buyerName,
    required this.buyerEmail,
    required this.status,
    required this.createdAt,
    this.paidAt,
  });

  final String id;
  final String productId;
  final String productName;
  final int quantity;

  /// Price × quantity, in minor units.
  final int amount;
  final String currency;
  final String buyerName;
  final String buyerEmail;

  /// unpaid | paid
  final String status;
  final DateTime createdAt;
  final DateTime? paidAt;

  bool get isPaid => status == 'paid';

  factory Order.fromJson(Map<String, dynamic> j) => Order(
    id: _s(j['id']),
    productId: _s(j['productId']),
    productName: _s(j['productName']),
    quantity: _i(j['quantity'], 1),
    amount: _i(j['amount']),
    currency: _s(j['currency'], 'USD'),
    buyerName: _s(j['buyerName']),
    buyerEmail: _s(j['buyerEmail']),
    status: _s(j['status'], 'unpaid'),
    createdAt: _time(j['createdAt']),
    paidAt: j['paidAt'] == null ? null : DateTime.tryParse(_s(j['paidAt']))?.toLocal(),
  );
}

/// POST /api/kit/orders: the order, its secret (for GET /api/kit/orders/{id}), and Stripe's page when Stripe takes the
/// payment (none with test payments: the order is paid at once).
class OrderResult {
  const OrderResult({required this.order, required this.orderToken, this.checkoutUrl});

  final Order order;
  final String orderToken;
  final String? checkoutUrl;

  factory OrderResult.fromJson(Map<String, dynamic> j) =>
      OrderResult(order: Order.fromJson(asMap(j['order'])), orderToken: _s(j['orderToken']), checkoutUrl: _url(j['checkoutUrl']));
}

/// POST /api/kit/bookings/{id}/pay: the booking, and Stripe's page when Stripe takes the payment (none with test
/// payments: the booking is paid at once).
class PayResult {
  const PayResult({required this.booking, this.checkoutUrl});

  final Booking booking;
  final String? checkoutUrl;

  factory PayResult.fromJson(Map<String, dynamic> j) => PayResult(booking: Booking.fromJson(asMap(j['booking'])), checkoutUrl: _url(j['checkoutUrl']));
}

String? _url(Object? v) => v is String && v.trim().isNotEmpty ? v.trim() : null;

/// GET /api/kit/config `payments`: who takes the money and what the use case sells (null when it takes no payments).
class PaymentsConfig {
  const PaymentsConfig({required this.provider, this.mode, this.price = 0, this.currency = 'USD', this.label = ''});

  /// stripe | test (test payments: nothing is charged)
  final String provider;

  /// booking | products | null
  final String? mode;

  /// The booking price in minor units (0 for products).
  final int price;
  final String currency;
  final String label;

  bool get isTest => provider != 'stripe';
  bool get sellsBookings => mode == 'booking';
  bool get sellsProducts => mode == 'products';

  static PaymentsConfig? fromJson(Object? v) {
    if (v is! Map) return null;
    final j = asMap(v);
    final mode = j['mode'];
    return PaymentsConfig(
      provider: _s(j['provider'], 'test'),
      mode: mode is String && mode.isNotEmpty ? mode : null,
      price: _i(j['price']),
      currency: _s(j['currency'], 'USD'),
      label: _s(j['label']),
    );
  }
}

class WebhookEvent {
  const WebhookEvent({required this.id, required this.type, required this.meetingId, required this.receivedAt, required this.verified});

  final String id;
  final String type;
  final String meetingId;
  final DateTime receivedAt;
  final bool verified;

  factory WebhookEvent.fromJson(Map<String, dynamic> j) => WebhookEvent(
    id: _s(j['id']),
    type: _s(j['type'], 'unknown'),
    meetingId: _s(j['meetingId']),
    receivedAt: _time(j['receivedAt']),
    verified: j['verified'] == true,
  );
}

class WaitingGuest {
  const WaitingGuest(this.booking, this.session);

  final Booking booking;
  final Session session;
}

class UpcomingSession {
  const UpcomingSession(this.session, this.bookings);

  final Session session;
  final List<Booking> bookings;
}

/// GET /api/kit/host/overview
class HostOverview {
  const HostOverview({required this.waiting, required this.upcoming, required this.events, required this.mode, this.orders = const []});

  final List<WaitingGuest> waiting;
  final List<UpcomingSession> upcoming;
  final List<WebhookEvent> events;

  /// The latest orders (use cases that sell).
  final List<Order> orders;
  final String mode;

  factory HostOverview.fromJson(Map<String, dynamic> j) => HostOverview(
    waiting: [for (final w in asMaps(j['waiting'])) WaitingGuest(Booking.fromJson(asMap(w['booking'])), Session.fromJson(asMap(w['session'])))],
    upcoming: [
      for (final u in asMaps(j['upcoming']))
        UpcomingSession(Session.fromJson(asMap(u['session'])), [for (final b in asMaps(u['bookings'])) Booking.fromJson(b)]),
    ],
    events: [for (final e in asMaps(j['events'])) WebhookEvent.fromJson(e)],
    orders: [for (final o in asMaps(j['orders'])) Order.fromJson(o)],
    mode: _s(j['mode'], 'demo'),
  );
}

/// GET /api/kit/config: everything the pages need to know about this kit (the server resolves the theme and use case
/// from KIT_THEME / KIT_USE_CASE over kit.config.json).
class ServerConfig {
  const ServerConfig({
    required this.mode,
    required this.appName,
    required this.theme,
    required this.useCase,
    required this.hostCodeHint,
    required this.domain,
    required this.timezone,
    required this.raw,
    this.payments,
  });

  /// demo | live
  final String mode;
  final String appName;
  final KitTheme theme;
  final UseCase useCase;

  /// "demo" in demo mode (the host code), null in live mode.
  final String? hostCodeHint;
  final String domain;

  /// KIT_TIMEZONE: times on the pages are shown in it.
  final String timezone;
  final Map<String, dynamic> raw;

  /// Null when the use case takes no payments.
  final PaymentsConfig? payments;

  bool get isDemo => mode != 'live';

  factory ServerConfig.fromJson(Map<String, dynamic> j) {
    final theme = KitTheme.fromJson(asMap(j['theme']));
    return ServerConfig(
      mode: _s(j['mode'], 'demo'),
      appName: _s(j['appName'], theme.name),
      theme: theme,
      useCase: UseCase.fromJson(asMap(j['useCase'])),
      hostCodeHint: j['hostCodeHint']?.toString(),
      domain: _s(asMap(j['conference'])['domain'], 'meethour.io'),
      timezone: _s(j['timezone'], 'UTC'),
      raw: j,
      payments: PaymentsConfig.fromJson(j['payments']),
    );
  }
}

/// The kit's meeting settings (Conference UI Settings + Config Settings), as the host dashboard edits them.
class ConferenceSettings {
  const ConferenceSettings({
    required this.toolbar,
    required this.ui,
    required this.config,
    required this.meetingOptions,
    required this.themeColors,
    required this.configSource,
  });

  final List<String> toolbar;
  final Map<String, dynamic> ui;
  final Map<String, dynamic> config;
  final List<String> meetingOptions;
  final bool themeColors;

  /// kit | account
  final String configSource;

  factory ConferenceSettings.fromJson(Map<String, dynamic> j) => ConferenceSettings(
    toolbar: j['toolbar'] is List ? [for (final v in j['toolbar'] as List) v.toString()] : const [],
    ui: asMap(j['ui']),
    config: asMap(j['config']),
    meetingOptions: j['meetingOptions'] is List ? [for (final v in j['meetingOptions'] as List) v.toString()] : const [],
    themeColors: j['themeColors'] != false,
    configSource: _s(j['configSource'], 'kit') == 'account' ? 'account' : 'kit',
  );

  ConferenceSettings copyWith({List<String>? toolbar, Map<String, dynamic>? config, bool? themeColors, String? configSource}) => ConferenceSettings(
    toolbar: toolbar ?? this.toolbar,
    ui: ui,
    config: config ?? this.config,
    meetingOptions: meetingOptions,
    themeColors: themeColors ?? this.themeColors,
    configSource: configSource ?? this.configSource,
  );

  /// The body of POST /api/kit/host/conference.
  Map<String, dynamic> toChoice() => {'toolbar': toolbar, 'config': config, 'themeColors': themeColors, 'configSource': configSource};
}

/// GET /api/kit/host/conference
class ConferenceData {
  const ConferenceData({required this.settings, required this.toolbar, required this.configOptions, required this.mode});

  final ConferenceSettings settings;
  final List<ToolbarOption> toolbar;
  final List<ConfigOption> configOptions;
  final String mode;

  factory ConferenceData.fromJson(Map<String, dynamic> j) => ConferenceData(
    settings: ConferenceSettings.fromJson(asMap(j['settings'])),
    toolbar: [for (final t in asMaps(j['toolbar'])) ToolbarOption.fromJson(t)],
    configOptions: [for (final o in asMaps(j['configOptions'])) ConfigOption.fromJson(o)],
    mode: _s(j['mode'], 'demo'),
  );
}

class Contact {
  const Contact({required this.id, required this.name, required this.email});

  final String id;
  final String name;
  final String email;

  factory Contact.fromJson(Map<String, dynamic> j) => Contact(id: _s(j['id']), name: _s(j['name']), email: _s(j['email']));
}

class Recording {
  const Recording({required this.name, required this.date, required this.duration, required this.meetingId});

  final String name;
  final String date;
  final String duration;
  final String meetingId;

  factory Recording.fromJson(Map<String, dynamic> j) =>
      Recording(name: _s(j['name']), date: _s(j['date']), duration: _s(j['duration']), meetingId: _s(j['meetingId']));
}
