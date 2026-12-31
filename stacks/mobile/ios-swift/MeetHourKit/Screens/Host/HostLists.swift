// Host dashboard › Webhooks, Contacts, Recordings and Orders.
import SwiftUI

/// Signs out and goes back to the dashboard when the stored host code stopped working (HOST_ACCESS_CODE changed).
@MainActor
private func signedOut(_ e: Error, _ kit: KitState, _ router: Router) -> Bool {
    guard isHostAuth(e) else { return false }
    kit.signOut()
    router.dismissToHost()
    return true
}

/// The latest events Meet Hour sent to the kit server (signature-checked there), and a button that sends a signed test
/// event through the same path.
struct WebhooksScreen: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @State private var events: [WebhookEvent]?
    @State private var loadError: Error?
    @State private var note = ""
    @State private var error = ""
    @State private var busy = false

    init(preview: [WebhookEvent]? = nil) { _events = State(initialValue: preview) }

    var body: some View {
        Group {
            if let loadError, events == nil {
                Screen { LoadProblem(error: loadError) { Task { await load() } } }
            } else {
                Screen {
                    Card {
                        H2("Webhook events")
                        Muted("Point Meet Hour (Developers › Webhooks) at this address on your public URL. Each event's signature is checked with MEETHOUR_WEBHOOK_SECRET.")
                        Mono("/api/webhooks/meethour")
                        KitButton(title: "Send a test webhook", busy: busy, icon: "send") { Task { await test() } }
                        if !note.isEmpty { AlertBox(note) }
                        if !error.isEmpty { AlertBox(error, tone: .error) }
                    }
                    if let events {
                        if events.isEmpty { Muted("No events yet.") }
                        ForEach(events) { ev in
                            ListRow(title: ev.type, subtitle: "\(ev.meetingId?.isEmpty == false ? ev.meetingId! : "—") · \(formatTime(ev.receivedAt))", mono: true) {
                                if ev.verified == false { Badge("Not verified", tone: .wait) } else { Badge("Verified", tone: .live) }
                            }
                        }
                    } else {
                        Loading("Loading…")
                    }
                }
            }
        }
        .onAppear { if kit.hostCode == nil { router.dismissToHost() } }
        .polling(every: 5, enabled: kit.hostCode != nil) { await load() }
    }

    private func load() async {
        guard let code = kit.hostCode else { return }
        do {
            events = try await kit.api.overview(code: code).events
            loadError = nil
        } catch {
            if !signedOut(error, kit, router) { loadError = error }
        }
    }

    private func test() async {
        guard let code = kit.hostCode else { return }
        note = ""
        error = ""
        busy = true
        defer { busy = false }
        do {
            _ = try await kit.api.webhookTest(code: code)
            note = "Test webhook received and its signature checked."
            await load()
        } catch {
            if !signedOut(error, kit, router) { self.error = error.localizedDescription }
        }
    }
}

/// Contacts / Recordings: a list from the kit server (your Meet Hour account in live mode).
struct HostListScreen: View {
    enum Kind { case contacts, recordings }
    let kind: Kind
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @State private var contacts: [Contact]?
    @State private var recordings: [Recording]?
    @State private var error: Error?

    init(kind: Kind, contacts: [Contact]? = nil, recordings: [Recording]? = nil) {
        self.kind = kind
        _contacts = State(initialValue: contacts)
        _recordings = State(initialValue: recordings)
    }

    var body: some View {
        Screen {
            if let error {
                LoadProblem(error: error) { Task { await load() } }
            } else if kind == .contacts, let contacts {
                if contacts.isEmpty { Muted("No contacts yet.") }
                ForEach(Array(contacts.enumerated()), id: \.offset) { _, c in ListRow(title: c.name, subtitle: c.email) }
            } else if kind == .recordings, let recordings {
                if recordings.isEmpty {
                    Muted(kit.mode == .live ? "No recordings yet." : "Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).")
                }
                ForEach(Array(recordings.enumerated()), id: \.offset) { _, r in
                    ListRow(title: r.name, subtitle: [r.date, r.duration].filter { !$0.isEmpty }.joined(separator: " · "))
                }
            } else {
                Loading("Loading…")
            }
        }
        .task {
            if kit.hostCode == nil { router.dismissToHost() } else if contacts == nil && recordings == nil { await load() }
        }
    }

    private func load() async {
        guard let code = kit.hostCode else { return }
        error = nil
        do {
            switch kind {
            case .contacts: contacts = try await kit.api.contacts(code: code).contacts
            case .recordings: recordings = try await kit.api.recordings(code: code).recordings
            }
        } catch {
            if !signedOut(error, kit, router) { self.error = error }
        }
    }
}

/// Orders of products use cases (live shopping, fundraising): the latest 20 from the host overview.
struct OrdersScreen: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @State private var orders: [Order]?
    @State private var error: Error?

    init(preview: [Order]? = nil) { _orders = State(initialValue: preview) }

    var body: some View {
        let copy = kit.useCase.copy
        Screen {
            if let error, orders == nil {
                LoadProblem(error: error) { Task { await load() } }
            } else if let orders {
                if orders.isEmpty { Muted(kit.f(copy.shop["empty"] ?? "No orders yet.")) }
                ForEach(orders) { o in
                    ListRow(title: "\(o.productName)\(o.quantity > 1 ? " × \(o.quantity)" : "") · \(formatMoney(o.amount, currency: o.currency))",
                            subtitle: "\(o.buyerName)\(o.buyerEmail.map { " · \($0)" } ?? "") · \(o.createdAt.map { formatTime($0) } ?? "")") {
                        Badge(o.status == "paid" ? kit.f(copy.pay["paid"] ?? "Paid") : kit.f(copy.pay["unpaid"] ?? "Not paid yet"), tone: o.status == "paid" ? .live : .wait)
                    }
                }
            } else {
                Loading("Loading…")
            }
        }
        .onAppear { if kit.hostCode == nil { router.dismissToHost() } }
        .polling(every: 5, enabled: kit.hostCode != nil) { await load() }
    }

    private func load() async {
        guard let code = kit.hostCode else { return }
        do {
            orders = try await kit.api.overview(code: code).orders
            error = nil
        } catch {
            if !signedOut(error, kit, router) { self.error = error }
        }
    }
}
