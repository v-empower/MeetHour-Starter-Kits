// Objects of the kit API (contract/kit-api.md in the starter kits repository).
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
  });

  final String id;
  final String sessionId;
  final String name;
  final String email;
  final String notes;

  /// booked | waiting | admitted | joined | left | cancelled
  final String status;

  bool get isWaiting => status == 'waiting';
  bool get isLetIn => status == 'admitted' || status == 'joined';

  factory Booking.fromJson(Map<String, dynamic> j) => Booking(
        id: _s(j['id']),
        sessionId: _s(j['sessionId']),
        name: _s(j['name']),
        email: _s(j['email']),
        notes: _s(j['notes']),
        status: _s(j['status'], 'booked'),
      );
}

class Slot {
  const Slot({required this.startsAt, required this.startsAtRaw, required this.available});

  final DateTime startsAt;

  /// The exact ISO string the server sent: booking sends it back unchanged.
  final String startsAtRaw;
  final bool available;

  factory Slot.fromJson(Map<String, dynamic> j) =>
      Slot(startsAt: _time(j['startsAt']), startsAtRaw: _s(j['startsAt']), available: j['available'] == true);
}

class SlotDay {
  const SlotDay({required this.date, required this.timezone, required this.slots});

  final String date;
  final String timezone;
  final List<Slot> slots;

  factory SlotDay.fromJson(Map<String, dynamic> j) => SlotDay(
        date: _s(j['date']),
        timezone: _s(j['timezone'], 'UTC'),
        slots: [for (final s in asMaps(j['slots'])) Slot.fromJson(s)],
      );
}

/// POST /api/kit/bookings
class BookingResult {
  const BookingResult({required this.booking, required this.session, required this.guestToken});

  final Booking booking;
  final Session session;
  final String guestToken;

  factory BookingResult.fromJson(Map<String, dynamic> j) => BookingResult(
        booking: Booking.fromJson(asMap(j['booking'])),
        session: Session.fromJson(asMap(j['session'])),
        guestToken: _s(j['guestToken']),
      );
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
    this.expiresAt,
  });

  final String domain;
  final String meetingId;
  final String jwt;
  final String passcode;
  final String apiKey;
  final String displayName;

  /// host | guest
  final String role;
  final bool demo;
  final DateTime? expiresAt;
  final JoinConference conference;

  bool get isHost => role == 'host';

  factory JoinInfo.fromJson(Map<String, dynamic> j) => JoinInfo(
        domain: _s(j['domain'], 'meethour.io'),
        meetingId: _s(j['meetingId']),
        jwt: _s(j['jwt']),
        passcode: _s(j['passcode']),
        apiKey: _s(j['apiKey']),
        displayName: _s(j['displayName']),
        role: _s(j['role'], 'guest'),
        demo: j['demo'] == true,
        expiresAt: j['expiresAt'] == null ? null : DateTime.tryParse(_s(j['expiresAt']))?.toLocal(),
        conference: JoinConference.fromJson(asMap(j['conference'])),
      );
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
  const HostOverview({required this.waiting, required this.upcoming, required this.events, required this.mode});

  final List<WaitingGuest> waiting;
  final List<UpcomingSession> upcoming;
  final List<WebhookEvent> events;
  final String mode;

  factory HostOverview.fromJson(Map<String, dynamic> j) => HostOverview(
        waiting: [
          for (final w in asMaps(j['waiting'])) WaitingGuest(Booking.fromJson(asMap(w['booking'])), Session.fromJson(asMap(w['session']))),
        ],
        upcoming: [
          for (final u in asMaps(j['upcoming']))
            UpcomingSession(Session.fromJson(asMap(u['session'])), [for (final b in asMaps(u['bookings'])) Booking.fromJson(b)]),
        ],
        events: [for (final e in asMaps(j['events'])) WebhookEvent.fromJson(e)],
        mode: _s(j['mode'], 'demo'),
      );
}

/// GET /api/kit/config: the server's mode, theme and use case.
class ServerConfig {
  const ServerConfig({required this.mode, required this.hostCodeHint, required this.domain, required this.raw});

  final String mode;
  final String? hostCodeHint;
  final String domain;
  final Map<String, dynamic> raw;

  bool get isDemo => mode != 'live';

  factory ServerConfig.fromJson(Map<String, dynamic> j) => ServerConfig(
        mode: _s(j['mode'], 'demo'),
        hostCodeHint: j['hostCodeHint']?.toString(),
        domain: _s(asMap(j['conference'])['domain'], 'meethour.io'),
        raw: j,
      );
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

  ConferenceSettings copyWith({List<String>? toolbar, Map<String, dynamic>? config, bool? themeColors, String? configSource}) =>
      ConferenceSettings(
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
