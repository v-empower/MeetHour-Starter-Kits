import XCTest
@testable import MeetHourKit

/// Answers requests from a table (path → status and body, or an error) and records what it was asked.
final class StubURLProtocol: URLProtocol {
    enum Answer {
        case json(Int, String)
        case fail(URLError.Code)
    }

    static var answers: [String: Answer] = [:]
    static var requests: [URLRequest] = []

    static func session() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubURLProtocol.self]
        return URLSession(configuration: config)
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        var recorded = request
        // URLSession hands the body over as a stream; keep it readable for the tests.
        if recorded.httpBody == nil, let stream = request.httpBodyStream {
            stream.open()
            var data = Data()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                data.append(buffer, count: n)
            }
            stream.close()
            recorded.httpBody = data
        }
        Self.requests.append(recorded)
        let url = request.url!
        let key = Self.answers.keys.sorted { $0.count > $1.count }.first { url.path == $0 || url.path.hasSuffix($0) }
        let answer = key.flatMap { Self.answers[$0] } ?? .json(404, #"{"error":"not_found","message":"No such kit API route."}"#)
        switch answer {
        case .fail(let code):
            client?.urlProtocol(self, didFailWithError: URLError(code))
        case .json(let status, let body):
            let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}
}

final class ApiBaseTests: XCTestCase {
    func testUsesTheExplicitAddressElseTheSimulatorHostOnApiPort() {
        XCTAssertEqual(resolveApiBase("http://192.168.1.20:3000/", port: nil), "http://192.168.1.20:3000")
        XCTAssertEqual(resolveApiBase("kit.example.com", port: nil), "http://kit.example.com")
        XCTAssertEqual(resolveApiBase("", port: nil), "http://localhost:3000")
        XCTAssertEqual(resolveApiBase(nil, port: nil), "http://localhost:3000")
        XCTAssertEqual(resolveApiBase("", port: 4200), "http://localhost:4200")
        XCTAssertEqual(resolveApiBase("   ", port: 13102), "http://localhost:13102")
        XCTAssertEqual(resolveApiBase(nil, port: 0), "http://localhost:3000")
        XCTAssertEqual(resolveApiBase("http://192.168.1.20:5000", port: 8080), "http://192.168.1.20:5000")
        XCTAssertEqual(normaliseBase("https://kit.example.com///"), "https://kit.example.com")
        XCTAssertEqual(normaliseBase("HTTPS://kit.example.com"), "HTTPS://kit.example.com")
    }

    func testReadsApiPortFromKitConfig() throws {
        let config = try JSONDecoder().decode(KitConfig.self, from: Data(#"{"theme":"clinic","useCase":"telehealth","stacks":{"web":"nextjs","mobile":"ios-swift"},"apiPort":3000}"#.utf8))
        XCTAssertEqual(config.apiPort, 3000)
        XCTAssertNil(config.apiUrl)
        XCTAssertEqual(resolveApiBase(config.apiUrl, port: config.apiPort), "http://localhost:3000")
    }
}

final class KitClientTests: XCTestCase {
    private var api: KitClient!

    override func setUp() {
        super.setUp()
        StubURLProtocol.answers = [:]
        StubURLProtocol.requests = []
        api = KitClient(baseUrl: "http://localhost:3000/", session: StubURLProtocol.session())
    }

    private var requests: [URLRequest] { StubURLProtocol.requests }
    private func body(_ i: Int) -> [String: Any]? {
        requests[i].httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    }

    private let session = #"{"id":"s_1","title":"Video visit","kind":"slot","startsAt":"2026-12-30T10:00:00Z","durationMin":30,"capacity":1,"seatsLeft":0,"status":"scheduled","hasMeeting":false}"#
    private func booking(_ status: String, payment: String = "none") -> String {
        #"{"id":"b_1","sessionId":"s_1","name":"Jordan Reyes","email":"jordan@example.com","notes":"","status":"\#(status)","paymentStatus":"\#(payment)","amount":2500,"currency":"USD","createdAt":"x","updatedAt":"x"}"#
    }

    func testSendsTheBookingTokenToGuestEndpointsAndJsonBodiesToPosts() async throws {
        StubURLProtocol.answers = [
            "/api/kit/bookings": .json(201, #"{"booking":\#(booking("booked")),"session":\#(session),"guestToken":"tok"}"#),
            "/api/kit/bookings/b_1": .json(200, #"{"booking":\#(booking("booked")),"session":\#(session)}"#),
            "/api/kit/bookings/b_1/checkin": .json(200, #"{"booking":\#(booking("waiting"))}"#),
        ]
        let booked = try await api.book(NewBooking(name: "Jordan Reyes", email: "jordan@example.com", notes: nil, startsAt: "2026-12-30T10:00:00.000Z"))
        XCTAssertEqual(booked.guestToken, "tok")
        XCTAssertEqual(requests[0].httpMethod, "POST")
        XCTAssertEqual(body(0) as NSDictionary?, ["name": "Jordan Reyes", "email": "jordan@example.com", "startsAt": "2026-12-30T10:00:00.000Z"])
        XCTAssertEqual(requests[0].value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertNil(requests[0].value(forHTTPHeaderField: "X-Booking-Token"))

        _ = try await api.booking("b_1", token: "tok")
        XCTAssertEqual(requests[1].url?.absoluteString, "http://localhost:3000/api/kit/bookings/b_1")
        XCTAssertEqual(requests[1].httpMethod, "GET")
        XCTAssertEqual(requests[1].value(forHTTPHeaderField: "X-Booking-Token"), "tok")
        XCTAssertNil(requests[1].value(forHTTPHeaderField: "X-Host-Code"))

        let r = try await api.checkin("b_1", token: "tok")
        XCTAssertEqual(r.booking.status, "waiting")
        XCTAssertEqual(requests[2].value(forHTTPHeaderField: "X-Booking-Token"), "tok")
        XCTAssertEqual(body(2) as NSDictionary?, [:])
    }

    func testSendsTheHostCodeToHostEndpoints() async throws {
        StubURLProtocol.answers = [
            "/api/kit/host/overview": .json(200, #"{"waiting":[],"upcoming":[],"events":[],"mode":"demo"}"#),
            "/api/kit/host/bookings/b_9/admit": .json(200, #"{"booking":\#(booking("admitted"))}"#),
            "/api/kit/host/conference": .json(200, #"{"settings":{"toolbar":["chat"],"ui":{},"config":{"prejoinPageEnabled":true},"meetingOptions":[],"themeColors":false,"configSource":"kit"}}"#),
            "/api/kit/host/sessions/s_1/join": .json(200, #"{"join":{"domain":"meethour.io","meetingId":"M1","jwt":"j","passcode":"p","displayName":"Clinician","role":"host","demo":true}}"#),
        ]
        let overview = try await api.overview(code: "demo")
        XCTAssertEqual(overview.orders, []) // a 1.0 kit server sends no orders
        XCTAssertEqual(requests[0].url?.absoluteString, "http://localhost:3000/api/kit/host/overview")
        XCTAssertEqual(requests[0].value(forHTTPHeaderField: "X-Host-Code"), "demo")
        _ = try await api.admit(code: "demo", bookingId: "b_9")
        XCTAssertEqual(requests[1].httpMethod, "POST")
        XCTAssertEqual(requests[1].value(forHTTPHeaderField: "X-Host-Code"), "demo")
        _ = try await api.saveConference(code: "demo", ConferenceUpdate(toolbar: ["chat"], themeColors: false))
        XCTAssertEqual(body(2) as NSDictionary?, ["toolbar": ["chat"], "themeColors": false])
        let join = try await api.hostJoin(code: "demo", sessionId: "s_1", name: "Clinician")
        XCTAssertEqual(join.join.role, "host")
        XCTAssertEqual(body(3) as NSDictionary?, ["name": "Clinician"])
    }

    func testEncodesPathAndQueryParts() async throws {
        StubURLProtocol.answers = ["/api/kit/slots": .json(200, #"{"date":"2026-12-30","timezone":"UTC","slots":[{"startsAt":"2026-12-30T09:00:00Z","available":true}]}"#)]
        let slots = try await api.slots(date: "2026-12-30")
        XCTAssertEqual(slots.slots.count, 1)
        XCTAssertEqual(requests[0].url?.absoluteString, "http://localhost:3000/api/kit/slots?date=2026-12-30")
        _ = try? await api.booking("b/../x", token: "t")
        XCTAssertEqual(requests[1].url?.absoluteString, "http://localhost:3000/api/kit/bookings/b%2F..%2Fx")
    }

    func testMapsApiErrorsToTheirCodesWithTheExtraFields() async throws {
        StubURLProtocol.answers = [
            "/api/kit/bookings/b_1/join": .json(409, #"{"error":"too_early","message":"It is too early to join.","startsAt":"2026-12-30T10:00:00Z"}"#),
            "/api/kit/bookings/b_2/join": .json(503, #"{"error":"demo_unavailable","message":"Demo meetings are switched off.","code":null}"#),
            "/api/kit/bookings/b_3/join": .json(402, #"{"error":"payment_required","message":"Please pay to join."}"#),
            "/api/kit/host/sessions/s_1/join": .json(402, #"{"error":"plan_required","plan":"webinar","message":"This needs the Meet Hour Webinar plan."}"#),
            "/api/kit/host/overview": .json(401, #"{"error":"host_auth","message":"Sign in with the host code."}"#),
        ]
        do {
            _ = try await api.join("b_1", token: "t")
            XCTFail("expected too_early")
        } catch let e as KitApiError {
            XCTAssertEqual(e.code, "too_early")
            XCTAssertEqual(e.status, 409)
            XCTAssertEqual(e.body["startsAt"], .string("2026-12-30T10:00:00Z"))
            XCTAssertEqual(e.url, "http://localhost:3000/api/kit/bookings/b_1/join")
        }
        do {
            _ = try await api.join("b_2", token: "t")
            XCTFail("expected demo_unavailable")
        } catch {
            XCTAssertTrue(isDemoUnavailable(error))
            XCTAssertEqual(error.localizedDescription, "Demo meetings are switched off.")
        }
        do {
            _ = try await api.join("b_3", token: "t")
            XCTFail("expected payment_required")
        } catch let e as KitApiError {
            XCTAssertTrue(e.isPaymentRequired)
        }
        do {
            _ = try await api.hostJoin(code: "x", sessionId: "s_1", name: nil)
            XCTFail("expected plan_required")
        } catch let e as KitApiError {
            XCTAssertTrue(e.isPlanRequired)
            XCTAssertEqual(e.body["plan"], .string("webinar"))
        }
        do {
            _ = try await api.overview(code: "wrong")
            XCTFail("expected host_auth")
        } catch {
            XCTAssertTrue(isHostAuth(error))
            XCTAssertFalse(isUnreachable(error))
        }
    }

    func testReportsAnUnreachableServerWithTheUrlItTried() async {
        StubURLProtocol.answers = ["/api/kit/config": .fail(.cannotConnectToHost)]
        do {
            _ = try await api.config()
            XCTFail("expected network")
        } catch let e as KitApiError {
            XCTAssertTrue(e.isUnreachable)
            XCTAssertEqual(e.code, "network")
            XCTAssertEqual(e.status, 0)
            XCTAssertEqual(e.url, "http://localhost:3000/api/kit/config")
            XCTAssertTrue(e.message.contains("http://localhost:3000"))
        } catch { XCTFail("\(error)") }
    }

    func testTimesOutAServerThatNeverAnswers() async {
        StubURLProtocol.answers = ["/api/kit/health": .fail(.timedOut)]
        do {
            _ = try await api.health()
            XCTFail("expected timeout")
        } catch let e as KitApiError {
            XCTAssertEqual(e.code, "timeout")
            XCTAssertTrue(e.isUnreachable)
        } catch { XCTFail("\(error)") }
    }

    func testExplainsAnswersThatAreNotJson() async {
        StubURLProtocol.answers = [
            "/api/kit/health": .json(200, "<html>hello</html>"),
            "/api/kit/config": .json(502, "<html>Bad gateway</html>"),
        ]
        do { _ = try await api.health(); XCTFail("expected bad_response") } catch let e as KitApiError {
            XCTAssertEqual(e.code, "bad_response")
        } catch { XCTFail("\(error)") }
        do { _ = try await api.config(); XCTFail("expected http_502") } catch let e as KitApiError {
            XCTAssertEqual(e.code, "http_502")
            XCTAssertEqual(e.status, 502)
        } catch { XCTFail("\(error)") }
    }

    func testReadsTheServerConfigWithPayments() async throws {
        let catalog = Bundled.catalog()
        let theme = String(data: try JSONEncoder().encode(catalog.themes.first { $0.key == "dental" }!), encoding: .utf8)!
        let useCase = String(data: try JSONEncoder().encode(catalog.useCases["paid-sessions"]!), encoding: .utf8)!
        StubURLProtocol.answers = ["/api/kit/config": .json(200, #"{"mode":"demo","appName":"Bright Smiles","theme":\#(theme),"useCase":\#(useCase),"brand":null,"conference":{"domain":"meethour.io"},"hostCodeHint":"demo","payments":{"provider":"test","mode":"booking","price":2500,"currency":"USD","label":"Seat"}}"#)]
        let config = try await api.config()
        XCTAssertEqual(config.theme?.key, "dental")
        XCTAssertEqual(config.useCase?.payment?.mode, "booking")
        XCTAssertEqual(config.payments, Payments(provider: "test", mode: "booking", price: 2500, currency: "USD", label: "Seat"))
        XCTAssertEqual(KitResolver.fromServer(theme: config.theme, useCase: config.useCase, appName: config.appName)?.appName, "Bright Smiles")
    }

    func testPaysForABookingAndBuysProducts() async throws {
        let order = #"{"id":"o_1","productId":"p_1","productName":"Linen apron","quantity":2,"amount":6400,"currency":"USD","buyerName":"Jordan Reyes","buyerEmail":"jordan@example.com","status":"unpaid","createdAt":"x","paidAt":null}"#
        StubURLProtocol.answers = [
            "/api/kit/bookings/b_1/pay": .json(200, #"{"booking":\#(booking("booked", payment: "unpaid")),"checkoutUrl":"https://checkout.stripe.com/c/pay/cs_test_1"}"#),
            "/api/kit/products": .json(200, #"{"products":[{"id":"p_1","name":"Linen apron","description":"Stonewashed linen.","price":3200,"currency":"USD","imageUrl":""}]}"#),
            "/api/kit/orders": .json(201, #"{"order":\#(order),"orderToken":"otok","checkoutUrl":"https://checkout.stripe.com/c/pay/cs_test_2"}"#),
            "/api/kit/orders/o_1": .json(200, #"{"order":\#(order.replacingOccurrences(of: "unpaid", with: "paid"))}"#),
        ]
        let paid = try await api.pay("b_1", token: "tok")
        XCTAssertEqual(paid.checkoutUrl, "https://checkout.stripe.com/c/pay/cs_test_1")
        XCTAssertEqual(paid.booking.paymentStatus, "unpaid")
        XCTAssertEqual(paid.booking.amount, 2500)
        XCTAssertEqual(requests[0].value(forHTTPHeaderField: "X-Booking-Token"), "tok")
        XCTAssertEqual(requests[0].httpMethod, "POST")

        let products = try await api.products().products
        XCTAssertEqual(products.first?.price, 3200)

        let ordered = try await api.order(NewOrder(productId: "p_1", quantity: 2, name: "Jordan Reyes", email: "jordan@example.com"))
        XCTAssertEqual(ordered.orderToken, "otok")
        XCTAssertEqual(body(2) as NSDictionary?, ["productId": "p_1", "quantity": 2, "name": "Jordan Reyes", "email": "jordan@example.com"])

        let again = try await api.order("o_1", token: "otok")
        XCTAssertEqual(again.order.status, "paid")
        XCTAssertEqual(requests[3].value(forHTTPHeaderField: "X-Order-Token"), "otok")
        XCTAssertNil(requests[3].value(forHTTPHeaderField: "X-Booking-Token"))
    }

    func testObservesASessionSilently() async throws {
        StubURLProtocol.answers = [
            "/api/kit/host/sessions/s_1/observe": .json(200, #"{"join":{"domain":"meethour.io","meetingId":"M1","jwt":"j","passcode":"p","displayName":"Reviewer (observer)","role":"observer","demo":true,"observerVisible":true,"conference":{"toolbar":["closedcaptions","filmstrip","fullscreen","hangup"],"config":{},"featureFlags":{}}}}"#),
            "/api/kit/host/sessions/s_2/observe": .json(404, #"{"error":"not_found","message":"This kit has no silent observer."}"#),
        ]
        let r = try await api.observe(code: "demo", sessionId: "s_1", name: "Reviewer")
        XCTAssertEqual(r.join.role, "observer")
        XCTAssertEqual(r.join.observerVisible, true)
        XCTAssertEqual(requests[0].value(forHTTPHeaderField: "X-Host-Code"), "demo")
        XCTAssertEqual(body(0) as NSDictionary?, ["name": "Reviewer"])
        do { _ = try await api.observe(code: "demo", sessionId: "s_2", name: nil); XCTFail("expected 404") } catch let e as KitApiError {
            XCTAssertEqual(e.status, 404)
        }
    }

    func testReadsOrdersInTheHostOverview() async throws {
        StubURLProtocol.answers = ["/api/kit/host/overview": .json(200, #"{"waiting":[],"upcoming":[],"events":[{"id":"e_1","type":"test","meetingId":"","receivedAt":"2026-12-30T10:00:00Z","verified":true,"data":{}}],"orders":[{"id":"o_1","productId":"p_1","productName":"Mug","quantity":1,"amount":1800,"currency":"USD","buyerName":"Ana","buyerEmail":"ana@example.com","status":"paid","createdAt":"2026-12-30T10:00:00Z","paidAt":"2026-12-30T10:01:00Z"}],"mode":"live"}"#)]
        let o = try await api.overview(code: "c")
        XCTAssertEqual(o.orders.first?.productName, "Mug")
        XCTAssertEqual(o.events.first?.verified, true)
        XCTAssertEqual(o.mode, .live)
    }
}
