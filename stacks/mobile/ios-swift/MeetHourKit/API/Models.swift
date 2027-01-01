// The kit API's objects (contract/kit-api.md › Objects), as the kit server sends them.
import Foundation

enum Mode: String, Codable { case demo, live }

struct Session: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var kind: String // slot | group | webinar | queue
    var startsAt: String
    var durationMin: Int
    var capacity: Int
    var seatsLeft: Int
    var status: String // scheduled | live | ended
    var hasMeeting: Bool?
}

struct Booking: Codable, Hashable, Identifiable {
    var id: String
    var sessionId: String
    var name: String
    var email: String?
    var notes: String?
    var status: String // booked | waiting | admitted | joined | left | cancelled
    var paymentStatus: String? // none | unpaid | paid (contract 1.1)
    var amount: Int?
    var currency: String?
    var createdAt: String?
    var updatedAt: String?
}

/// One purchase of a product (live shopping, fundraising donations).
struct Order: Codable, Hashable, Identifiable {
    var id: String
    var productId: String
    var productName: String
    var quantity: Int
    var amount: Int
    var currency: String
    var buyerName: String
    var buyerEmail: String?
    var status: String // unpaid | paid
    var createdAt: String?
    var paidAt: String?
}

/// A product over the API (use cases with payment.mode "products").
struct Product: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var description: String?
    var price: Int
    var currency: String
    var imageUrl: String?
}

/// GET /api/kit/config › payments: how this kit takes money, or nil when the use case takes none.
struct Payments: Codable, Hashable {
    var provider: String // stripe | test
    var mode: String?    // booking | products
    var price: Int?
    var currency: String?
    var label: String?
}

struct Join: Codable, Hashable {
    var domain: String
    var meetingId: String
    var jwt: String
    var passcode: String?
    var apiKey: String?
    var displayName: String
    var role: String // host | guest | observer
    var demo: Bool
    /// Demo mode has no ghost mode: the observer joins as a visible guest.
    var observerVisible: Bool?
    var expiresAt: String?
    var scriptUrl: String?
    var apiBase: String?
    var joinUrl: String?
    var conference: Conference?

    struct Conference: Codable, Hashable {
        var toolbar: [String]?
        var config: [String: JSONValue]?
        var featureFlags: [String: JSONValue]?
    }
}

struct WebhookEvent: Codable, Hashable, Identifiable {
    var id: String
    var type: String
    var meetingId: String?
    var receivedAt: String
    var verified: Bool?
}

/// GET /api/kit/config. The theme and use case are kept only when they decode as a whole (an older or different
/// server's answer leaves the bundled kit in place).
struct ServerConfig: Decodable {
    var mode: Mode
    var appName: String?
    var theme: Theme?
    var useCase: UseCase?
    var hostCodeHint: String?
    var payments: Payments?

    private enum Keys: String, CodingKey { case mode, appName, theme, useCase, hostCodeHint, payments }

    init(mode: Mode, appName: String? = nil, theme: Theme? = nil, useCase: UseCase? = nil, hostCodeHint: String? = nil, payments: Payments? = nil) {
        self.mode = mode
        self.appName = appName
        self.theme = theme
        self.useCase = useCase
        self.hostCodeHint = hostCodeHint
        self.payments = payments
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        mode = (try? c.decode(Mode.self, forKey: .mode)) ?? .demo
        appName = try? c.decodeIfPresent(String.self, forKey: .appName)
        theme = try? c.decodeIfPresent(Theme.self, forKey: .theme)
        useCase = try? c.decodeIfPresent(UseCase.self, forKey: .useCase)
        hostCodeHint = try? c.decodeIfPresent(String.self, forKey: .hostCodeHint)
        payments = try? c.decodeIfPresent(Payments.self, forKey: .payments)
    }
}

struct Health: Decodable {
    var ok: Bool
    var mode: Mode
    var theme: String?
    var useCase: String?
    var version: String?
}

struct Slot: Codable, Hashable {
    var startsAt: String
    var available: Bool
}

struct SlotsAnswer: Decodable {
    var date: String
    var timezone: String?
    var slots: [Slot]
}

struct SessionsAnswer: Decodable { var sessions: [Session] }

struct BookAnswer: Decodable {
    var booking: Booking
    var session: Session
    var guestToken: String
}

struct BookingAnswer: Decodable {
    var booking: Booking
    var session: Session
}

struct BookingOnly: Decodable { var booking: Booking }
struct PayAnswer: Decodable { var booking: Booking; var checkoutUrl: String? }
struct ProductsAnswer: Decodable { var products: [Product] }
struct OrderAnswer: Decodable { var order: Order; var orderToken: String?; var checkoutUrl: String? }
struct JoinAnswer: Decodable { var join: Join }
struct SessionAnswer: Decodable { var session: Session }
struct OkAnswer: Decodable { var ok: Bool }
struct EventAnswer: Decodable { var event: WebhookEvent }

struct Overview: Decodable {
    var waiting: [Waiting]
    var upcoming: [Upcoming]
    var events: [WebhookEvent]
    var orders: [Order]
    var mode: Mode

    private enum Keys: String, CodingKey { case waiting, upcoming, events, orders, mode }

    init(waiting: [Waiting], upcoming: [Upcoming], events: [WebhookEvent], orders: [Order], mode: Mode) {
        self.waiting = waiting
        self.upcoming = upcoming
        self.events = events
        self.orders = orders
        self.mode = mode
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        waiting = try c.decode([Waiting].self, forKey: .waiting)
        upcoming = try c.decode([Upcoming].self, forKey: .upcoming)
        events = try c.decodeIfPresent([WebhookEvent].self, forKey: .events) ?? []
        // A 1.0 kit server has no orders.
        orders = (try? c.decodeIfPresent([Order].self, forKey: .orders)) ?? []
        mode = (try? c.decode(Mode.self, forKey: .mode)) ?? .demo
    }

    struct Waiting: Decodable, Hashable { var booking: Booking; var session: Session }
    struct Upcoming: Decodable, Hashable { var session: Session; var bookings: [Booking] }
}

struct ConferenceSettings: Codable, Equatable {
    var toolbar: [String]
    var ui: [String: JSONValue]?
    var config: [String: JSONValue]
    var meetingOptions: [String]
    var themeColors: Bool
    var configSource: String // kit | account
}

struct ConferenceAnswer: Decodable {
    var settings: ConferenceSettings
    var toolbar: [ToolbarButton]
    var configOptions: [ConfigOption]
    var mode: Mode
}

struct SettingsAnswer: Decodable { var settings: ConferenceSettings }

struct Contact: Decodable, Hashable { var id: String; var name: String; var email: String }
struct ContactsAnswer: Decodable { var contacts: [Contact] }

struct Recording: Decodable, Hashable {
    var name: String
    var date: String
    var duration: String
    var meetingId: String

    private enum Keys: String, CodingKey { case name, date, duration, meetingId }

    // Meet Hour sends some of these as numbers; the list shows them as text either way.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        func text(_ key: Keys) -> String { ((try? c.decodeIfPresent(JSONValue.self, forKey: key)) ?? nil)?.text ?? "" }
        name = text(.name).isEmpty ? "Recording" : text(.name)
        date = text(.date)
        duration = text(.duration)
        meetingId = text(.meetingId)
    }
}
struct RecordingsAnswer: Decodable { var recordings: [Recording] }

struct NewBooking: Encodable {
    var name: String
    var email: String
    var notes: String?
    var startsAt: String?
    var sessionId: String?
}

struct NewOrder: Encodable {
    var productId: String
    var quantity: Int
    var name: String
    var email: String
}

struct NewSession: Encodable {
    var title: String
    var startsAt: String
    var durationMin: Int
    var capacity: Int
}

/// POST /api/kit/host/conference: only what the host changed.
struct ConferenceUpdate: Encodable {
    var toolbar: [String]?
    var config: [String: JSONValue]?
    var themeColors: Bool?
    var configSource: String?
}
