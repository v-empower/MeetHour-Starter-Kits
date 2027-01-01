import SwiftUI
import XCTest
@testable import MeetHourKit

/// Every screen, for every theme (the 22 dashboard themes and My brand) × every use case (18), in light and dark:
/// each one is laid out in a window and must show that kit's own texts, in that theme's colours.
@MainActor
final class ScreenMatrixTests: XCTestCase {
    private let catalog = Bundled.catalog()
    private var window: UIWindow!
    /// One hosting controller for every screen: each render replaces its root view (a new identity, so nothing carries
    /// over), which keeps SwiftUI's memory flat across the thousands of renders.
    private var host: UIHostingController<AnyView>!
    private var renders = 0

    override func setUp() async throws {
        try await super.setUp()
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        window = scene.map { UIWindow(windowScene: $0) } ?? UIWindow()
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
        host = UIHostingController(rootView: AnyView(EmptyView()))
        window.rootViewController = host
        window.isHidden = false
        StubURLProtocol.answers = [:]
    }

    override func tearDown() async throws {
        window.isHidden = true
        window.rootViewController = nil
        host = nil
        window = nil
        try await super.tearDown()
    }

    private let brand: [String: JSONValue] = [
        "name": .string("Acme Care"),
        "colors": .object(["primary": .string("#7c3aed"), "primary_hover": .string("#6d28d9"), "dark": .string("#2e1065"), "accent": .string("#f59e0b")]),
        "texts": .object(["text1": .string("Acme Care, on video"), "title": .string("Acme Care")]),
    ]

    func testRendersEveryScreenForEveryThemeAndUseCase() throws {
        let themes = catalog.themes.map(\.key) + ["my-brand"]
        let useCases = catalog.useCases.keys.sorted()
        XCTAssertEqual(themes.count * useCases.count, 414)
        // TEST_RUNNER_KIT_MATRIX_LIMIT=<n> xcodebuild test ... checks only the first n cells (a quick run while developing).
        let limit = ProcessInfo.processInfo.environment["KIT_MATRIX_LIMIT"].flatMap(Int.init)
        var cells = 0
        for theme in themes {
            for key in useCases where limit == nil || cells < limit! {
                try checkCell(theme: theme, useCase: key)
                cells += 1
            }
        }
        if limit == nil { XCTAssertEqual(cells, 414) }
    }

    // MARK: - One cell

    private func checkCell(theme themeKey: String, useCase key: String) throws {
        let config = KitConfig(theme: themeKey, useCase: key, appName: nil, apiUrl: "http://kit.test", apiPort: nil, brand: themeKey == "my-brand" ? brand : nil)
        let signedIn = KeychainStore(prefix: "io.meethour.starterkit.matrix.in")
        signedIn.setHostCode("demo")
        let signedOut = KeychainStore(prefix: "io.meethour.starterkit.matrix.out")
        signedOut.clearHostCode()
        let session = StubURLProtocol.session()
        let kit = KitState(catalog: catalog, config: config, store: signedIn, session: session)
        let u = kit.useCase
        let theme = kit.theme
        XCTAssertEqual(u.key, key)
        XCTAssertEqual(theme.key, themeKey)
        // What the kit server says about itself (payments for paid and products use cases).
        let payments = u.payment.map { Payments(provider: "test", mode: $0.mode, price: $0.price, currency: $0.currency ?? "USD", label: $0.label) }
        kit.adopt(ServerConfig(mode: .demo, appName: kit.appName, theme: theme, useCase: u, hostCodeHint: "demo", payments: payments))
        let guest = KitState(catalog: catalog, config: config, store: signedOut, session: session)
        guest.adopt(ServerConfig(mode: .demo, appName: kit.appName, theme: theme, useCase: u, hostCodeHint: "demo", payments: payments))
        let live = KitState(catalog: catalog, config: config, store: signedIn, session: session)
        live.adopt(ServerConfig(mode: .live, appName: kit.appName, theme: theme, useCase: u, hostCodeHint: nil, payments: payments))

        let f = kit.f
        let cell = "\(themeKey) × \(key)"
        let session1 = Session(id: "s_1", title: "\(u.shortName) \(u.session.noun)", kind: u.flow == .oneToOne ? "slot" : u.flow.rawValue,
                               startsAt: "2030-01-07T10:00:00.000Z", durationMin: u.session.durationMin, capacity: u.session.capacity,
                               seatsLeft: max(0, u.session.capacity - 1), status: "scheduled", hasMeeting: false)
        let paid = u.payment?.mode == "booking"
        let booking = Booking(id: "b_1", sessionId: "s_1", name: "Jordan Reyes", email: "jordan@example.com", notes: "",
                              status: u.admit ? "waiting" : "booked", paymentStatus: paid ? "unpaid" : "none",
                              amount: u.payment?.price, currency: u.payment?.currency)
        let order = Order(id: "o_1", productId: "p_1", productName: "Gift card", quantity: 2, amount: 5000, currency: "USD",
                          buyerName: "Ana Silva", buyerEmail: "ana@example.com", status: "paid", createdAt: "2030-01-07T10:05:00.000Z", paidAt: nil)
        let overview = Overview(waiting: u.admit ? [.init(booking: booking, session: session1)] : [],
                                upcoming: [.init(session: session1, bookings: [booking])], events: [], orders: [order], mode: .demo)
        var scheduled = session1
        scheduled.hasMeeting = true
        let liveOverview = Overview(waiting: [], upcoming: [.init(session: scheduled, bookings: [])], events: [], orders: [], mode: .live)
        let conference = ConferenceAnswer(
            settings: ConferenceSettings(toolbar: ["microphone", "camera", "chat", "hangup"], ui: [:], config: ["prejoinPageEnabled": .bool(true), "customResolution": .string("720")],
                                         meetingOptions: ["ALLOW_GUEST"], themeColors: true, configSource: "kit"),
            toolbar: catalog.conference.toolbar, configOptions: catalog.conference.configOptions, mode: .demo)

        var screens: [(String, AnyView, KitState, [String])] = [
            ("home", AnyView(HomeScreen()), guest, [theme.texts.text1, f(u.copy.cta), theme.texts.features_title, "How it works"]),
            ("visit (getting ready)", AnyView(VisitScreen(id: "b_1", tokenParam: "tok")), guest, ["Getting your \(u.session.noun) ready…"]),
            ("ended (guest)", AnyView(EndedScreen(who: "guest", id: "b_1", token: "tok")), guest, [f(u.copy.visit["ended"]), "Back to home"]),
            ("ended (host)", AnyView(EndedScreen(who: "host", id: nil, token: nil)), kit, [f(u.copy.visit["ended"]), "Back to the dashboard"]),
            ("host sign-in", AnyView(HostDashboard()), guest, [f(u.copy.host["title"]), "Host code", "Sign in"]),
            ("host dashboard", AnyView(HostDashboard(preview: overview)), kit, [f(u.copy.host["upcoming"]), session1.title, "Meeting settings"]),
            ("host dashboard (live)", AnyView(HostDashboard(preview: liveOverview)), live,
             [f(u.copy.demo["scheduled"]), "Live: meetings on your Meet Hour account."] + (u.plan == "webinar" ? [f(u.copy.plan["webinar"])] : [])),
            ("meeting settings", AnyView(MeetingSettingsScreen(preview: conference)), kit, ["Toolbar buttons", "Joining and video", "Save meeting settings"]),
            ("webhooks", AnyView(WebhooksScreen(preview: [WebhookEvent(id: "e_1", type: "join_meeting", meetingId: "MHR1", receivedAt: "2030-01-07T10:01:00Z", verified: true)])), kit,
             ["Webhook events", "join_meeting", "Send a test webhook"]),
            ("contacts", AnyView(HostListScreen(kind: .contacts, contacts: [Contact(id: "c_1", name: "Ana Silva", email: "ana@example.com")])), kit, ["Ana Silva"]),
            ("recordings", AnyView(HostListScreen(kind: .recordings, recordings: [])), kit, ["Recordings of your meetings show here"]),
            ("join problem", AnyView(Screen { JoinProblem(error: KitApiError(message: "Demo meetings are switched off.", code: "demo_unavailable", status: 503, url: "")) }), guest,
             ["Demo meetings are not available right now"]),
        ]
        if hasBooking(u) {
            let preview: (slots: [Slot]?, sessions: [Session]?) = u.flow == .oneToOne
                ? ([Slot(startsAt: "2030-01-07T10:00:00.000Z", available: true), Slot(startsAt: "2030-01-07T10:30:00.000Z", available: false)], nil)
                : u.flow == .queue ? (nil, nil) : (nil, [session1])
            var texts = [f(u.copy.book["intro"]), f(u.copy.book["submit"])]
            if u.flow == .group || u.flow == .webinar { texts.append(session1.title) }
            screens.append(("book", AnyView(BookScreen(preview: preview)), guest, texts))
        }
        let waitingTitle = paid ? f(u.copy.book["done"]) : u.admit ? f(u.copy.waiting["title"]) : f(u.copy.book["done"])
        var waitingTexts = [waitingTitle, session1.title, "Jordan Reyes", u.copy.demo["booked"] ?? ""]
        if paid { waitingTexts += [f(u.copy.pay["test"]), f(u.copy.pay["button"], ["amount": formatMoney(u.payment?.price ?? 0, currency: u.payment?.currency)])] }
        screens.append(("waiting", AnyView(WaitingScreen(id: "b_1", tokenParam: "tok", preview: BookingAnswer(booking: booking, session: session1))), guest, waitingTexts))
        if u.payment?.mode == "products" {
            let product = Product(id: "p_1", name: "Gift card", description: "Spend it on anything.", price: 2500, currency: "USD", imageUrl: "")
            screens.append(("shop", AnyView(Screen { ShopPanel(preview: ([product], [order])) }), guest,
                            [f(u.copy.shop["title"]), "Gift card", f(u.copy.shop["buy"]), f(u.copy.pay["test"])]))
            screens.append(("orders", AnyView(OrdersScreen(preview: [order])), kit, ["Gift card × 2 · \(formatMoney(5000, currency: "USD"))"]))
        }

        for scheme in [ColorScheme.light, .dark] {
            let tokens = kit.tokens(for: scheme)
            for (name, view, state, texts) in screens {
                let (labels, image) = render(view, kit: state, scheme: scheme)
                let all = labels.joined(separator: "\n")
                for text in texts where !text.isEmpty {
                    XCTAssertTrue(all.contains(text), "\(cell) \(scheme) \(name): \"\(text)\" not on screen")
                }
                // Drawn in this theme's colours: its page background shows (light white, dark the theme's own dark).
                XCTAssertTrue(image.contains(tokens.bg), "\(cell) \(scheme) \(name): background \(tokens.bg) not drawn")
            }
        }
    }

    // MARK: - Rendering

    private func render(_ view: AnyView, kit: KitState, scheme: ColorScheme) -> ([String], Pixels) {
        autoreleasepool {
            renders += 1
            let palette = Palette(tokens: kit.tokens(for: scheme))
            let root = NavigationStack { view.kitHeader(palette) }
                .environmentObject(kit)
                .environmentObject(Router())
                .environment(\.t, palette)
                .environment(\.colorScheme, scheme)
                .id(renders)
            // The texts the screen's views draw while it is laid out (ScreenTexts, off in the app).
            ScreenTexts.recording = []
            defer { ScreenTexts.recording = nil }
            host.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light
            host.rootView = AnyView(root)
            host.view.frame = window.bounds
            host.view.setNeedsLayout()
            host.view.layoutIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            host.view.layoutIfNeeded()
            let pixels = Pixels(host.view)
            return (ScreenTexts.recording ?? [], pixels)
        }
    }
}

/// A small bitmap of a view, to check that the theme colours are drawn.
struct Pixels {
    private var data: [UInt8] = []
    private var count = 0

    init(_ view: UIView) {
        let width = 78, height = 168 // a fifth of 390 × 844
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let drawn: Bool = bytes.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                          space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.scaleBy(x: CGFloat(width) / view.bounds.width, y: CGFloat(height) / view.bounds.height)
            context.translateBy(x: 0, y: view.bounds.height)
            context.scaleBy(x: 1, y: -1)
            UIGraphicsPushContext(context)
            view.drawHierarchy(in: view.bounds, afterScreenUpdates: true)
            UIGraphicsPopContext()
            return true
        }
        if drawn {
            data = bytes
            count = width * height
        }
    }

    /// True when some pixel is within a small distance of the colour.
    func contains(_ hex: String, tolerance: Int = 6) -> Bool {
        let (r, g, b) = hexToRgb(hex)
        for i in 0..<count {
            let o = i * 4
            if abs(Int(data[o]) - Int(r)) <= tolerance && abs(Int(data[o + 1]) - Int(g)) <= tolerance && abs(Int(data[o + 2]) - Int(b)) <= tolerance {
                return true
            }
        }
        return false
    }
}
