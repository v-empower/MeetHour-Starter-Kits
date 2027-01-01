// Kit API client (contract/kit-api.md). The app talks to the kit's web backend only: guest calls carry the booking's
// private token (X-Booking-Token), host calls the host code (X-Host-Code). Every failure becomes a KitApiError with a
// code the screens can act on: the API's own `error` ("not_admitted", "demo_unavailable", "host_auth" ...), or
// "network" when the server could not be reached at all (with the URL that was tried).
import Foundation

struct KitApiError: Error, LocalizedError, Equatable {
    var message: String
    /// The API's error code, "network" (no answer), "timeout", "bad_response" (not JSON) or "http_<status>".
    var code: String
    /// HTTP status; 0 when the server was not reached.
    var status: Int
    /// The full URL that was requested.
    var url: String
    /// The parsed error body (extra fields such as startsAt for "too_early").
    var body: [String: JSONValue] = [:]

    var errorDescription: String? { message }

    var isUnreachable: Bool { code == "network" || code == "timeout" }
    var isPaymentRequired: Bool { code == "payment_required" }
    var isPlanRequired: Bool { code == "plan_required" }
    var isDemoUnavailable: Bool { code == "demo_unavailable" }
    var isHostAuth: Bool { code == "host_auth" || status == 401 }
}

func isUnreachable(_ e: Error?) -> Bool { (e as? KitApiError)?.isUnreachable ?? false }
func isHostAuth(_ e: Error?) -> Bool { (e as? KitApiError)?.isHostAuth ?? false }
func isDemoUnavailable(_ e: Error?) -> Bool { (e as? KitApiError)?.isDemoUnavailable ?? false }

/// Normalise a base URL: no trailing slash, http:// added when no scheme is given.
func normaliseBase(_ url: String) -> String {
    var trimmed = url.trimmingCharacters(in: .whitespacesAndNewlines)
    while trimmed.hasSuffix("/") { trimmed.removeLast() }
    if trimmed.isEmpty { return trimmed }
    return trimmed.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) != nil ? trimmed : "http://\(trimmed)"
}

/// The kit API base URL: kit.config.json "apiUrl", else the Mac running the iOS Simulator (localhost) on the web
/// stack's port (kit.config.json "apiPort", written by the kit generator: Next.js 3000, Laravel 8000 ...), else 3000.
func resolveApiBase(_ explicit: String?, port: Int?) -> String {
    if let explicit, !explicit.trimmingCharacters(in: .whitespaces).isEmpty { return normaliseBase(explicit) }
    let p = (port ?? 0) > 0 ? port! : 3000
    return "http://localhost:\(p)"
}

final class KitClient {
    let baseUrl: String
    private let session: URLSession
    private let timeout: TimeInterval

    init(baseUrl: String, session: URLSession = .shared, timeout: TimeInterval = 15) {
        self.baseUrl = normaliseBase(baseUrl)
        self.session = session
        self.timeout = timeout
    }

    enum Auth {
        case none
        case booking(String?)
        case order(String?)
        case host(String?)
    }

    private static let encoder = JSONEncoder()

    func request<T: Decodable>(_ path: String, method: String? = nil, body: Encodable? = nil, auth: Auth = .none) async throws -> T {
        let urlText = baseUrl + path
        let verb = method ?? (body != nil ? "POST" : "GET")
        guard let url = URL(string: urlText) else {
            throw KitApiError(message: "Can't reach the kit server at \(baseUrl).", code: "network", status: 0, url: urlText)
        }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        req.httpMethod = verb
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if body != nil || verb == "POST" { req.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        switch auth {
        case .booking(let token): if let token, !token.isEmpty { req.setValue(token, forHTTPHeaderField: "X-Booking-Token") }
        case .order(let token): if let token, !token.isEmpty { req.setValue(token, forHTTPHeaderField: "X-Order-Token") }
        case .host(let code): if let code, !code.isEmpty { req.setValue(code, forHTTPHeaderField: "X-Host-Code") }
        case .none: break
        }
        if let body { req.httpBody = try Self.encoder.encode(AnyEncodable(body)) }
        else if verb == "POST" { req.httpBody = Data("{}".utf8) }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: req)
        } catch let error as URLError where error.code == .timedOut {
            throw KitApiError(message: "The kit server at \(baseUrl) did not answer in time.", code: "timeout", status: 0, url: urlText)
        } catch {
            throw KitApiError(message: "Can't reach the kit server at \(baseUrl).", code: "network", status: 0, url: urlText)
        }

        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json: JSONValue? = data.isEmpty ? .object([:]) : try? JSONDecoder().decode(JSONValue.self, from: data)
        if !(200..<300).contains(status) {
            let object = json?.objectValue
            let code = object?["error"]?.stringValue ?? "http_\(status)"
            let given = object?["message"]?.stringValue ?? ""
            let message = given.isEmpty ? "The kit server answered \(status)." : given
            throw KitApiError(message: message, code: code, status: status, url: urlText, body: object ?? [:])
        }
        guard json != nil else {
            throw KitApiError(message: "The kit server at \(baseUrl) did not answer with JSON. Is apiUrl pointing at the kit's web app?",
                              code: "bad_response", status: status, url: urlText)
        }
        do {
            return try JSONDecoder().decode(T.self, from: data.isEmpty ? Data("{}".utf8) : data)
        } catch {
            throw KitApiError(message: "The kit server's answer to \(path) was not what this app expects.", code: "bad_response", status: status, url: urlText)
        }
    }

    private func post<T: Decodable>(_ path: String, _ body: Encodable = [String: String](), auth: Auth = .none) async throws -> T {
        try await request(path, method: "POST", body: body, auth: auth)
    }

    /// Like JavaScript's encodeURIComponent.
    private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

    private func id(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: Self.unreserved) ?? value
    }

    // MARK: Public endpoints

    func health() async throws -> Health { try await request("/api/kit/health") }
    func config() async throws -> ServerConfig { try await request("/api/kit/config") }
    func slots(date: String) async throws -> SlotsAnswer { try await request("/api/kit/slots?date=\(id(date))") }
    func sessions() async throws -> SessionsAnswer { try await request("/api/kit/sessions") }
    func book(_ body: NewBooking) async throws -> BookAnswer { try await post("/api/kit/bookings", body) }
    func booking(_ bookingId: String, token: String?) async throws -> BookingAnswer {
        try await request("/api/kit/bookings/\(id(bookingId))", auth: .booking(token))
    }
    func checkin(_ bookingId: String, token: String?) async throws -> BookingOnly {
        try await post("/api/kit/bookings/\(id(bookingId))/checkin", auth: .booking(token))
    }
    func join(_ bookingId: String, token: String?) async throws -> JoinAnswer {
        try await post("/api/kit/bookings/\(id(bookingId))/join", auth: .booking(token))
    }

    // MARK: Payments, products and orders (contract 1.1)

    /// Pay for a booking: Stripe answers a checkoutUrl to open in the browser; test payments are paid at once.
    func pay(_ bookingId: String, token: String?, returnUrl: String? = nil) async throws -> PayAnswer {
        let body: [String: String] = returnUrl.map { ["returnUrl": $0] } ?? [:]
        return try await post("/api/kit/bookings/\(id(bookingId))/pay", body, auth: .booking(token))
    }
    func products() async throws -> ProductsAnswer { try await request("/api/kit/products") }
    func order(_ body: NewOrder) async throws -> OrderAnswer { try await post("/api/kit/orders", body) }
    func order(_ orderId: String, token: String?) async throws -> OrderAnswer {
        try await request("/api/kit/orders/\(id(orderId))", auth: .order(token))
    }

    // MARK: Host endpoints (X-Host-Code)

    func hostLogin(code: String) async throws -> OkAnswer { try await post("/api/kit/host/login", ["code": code]) }
    func overview(code: String) async throws -> Overview { try await request("/api/kit/host/overview", auth: .host(code)) }
    func admit(code: String, bookingId: String) async throws -> BookingOnly {
        try await post("/api/kit/host/bookings/\(id(bookingId))/admit", auth: .host(code))
    }
    func hostJoin(code: String, sessionId: String, name: String?) async throws -> JoinAnswer {
        let body: [String: String] = name.map { ["name": $0] } ?? [:]
        return try await post("/api/kit/host/sessions/\(id(sessionId))/join", body, auth: .host(code))
    }
    /// Quality review: join a session as a silent observer (404 when the use case has no observer).
    func observe(code: String, sessionId: String, name: String?) async throws -> JoinAnswer {
        let body: [String: String] = name.map { ["name": $0] } ?? [:]
        return try await post("/api/kit/host/sessions/\(id(sessionId))/observe", body, auth: .host(code))
    }
    func createSession(code: String, _ body: NewSession) async throws -> SessionAnswer {
        try await post("/api/kit/host/sessions", body, auth: .host(code))
    }
    func conference(code: String) async throws -> ConferenceAnswer { try await request("/api/kit/host/conference", auth: .host(code)) }
    func saveConference(code: String, _ body: ConferenceUpdate) async throws -> SettingsAnswer {
        try await post("/api/kit/host/conference", body, auth: .host(code))
    }
    func resetConference(code: String) async throws -> SettingsAnswer {
        try await post("/api/kit/host/conference/reset", auth: .host(code))
    }
    func webhookTest(code: String) async throws -> EventAnswer { try await post("/api/kit/host/webhook-test", auth: .host(code)) }
    func contacts(code: String) async throws -> ContactsAnswer { try await request("/api/kit/host/contacts", auth: .host(code)) }
    func recordings(code: String) async throws -> RecordingsAnswer { try await request("/api/kit/host/recordings", auth: .host(code)) }
}

/// Lets request() take any Encodable body.
private struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}
