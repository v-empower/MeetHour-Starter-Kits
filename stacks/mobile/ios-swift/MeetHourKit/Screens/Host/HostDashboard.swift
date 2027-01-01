// Host dashboard: sign in with the host code (kept in the Keychain), see who is waiting and admit them, start a
// session as host (moderator) or observe it silently (quality review), add sessions (classes, webinars), and open the
// meeting settings, webhooks, contacts, recordings and orders. Refreshes every 5 seconds while it is on screen.
import SwiftUI

struct HostDashboard: View {
    /// Overview data to show at once (tests and previews); the screen loads its own otherwise.
    var preview: Overview?
    @EnvironmentObject private var kit: KitState
    @State private var notice: String?

    var body: some View {
        if let code = kit.hostCode {
            Dashboard(code: code, data: preview) { notice = "The host code changed on the kit server. Please sign in again." }
        } else {
            SignIn(notice: notice)
        }
    }
}

private struct SignIn: View {
    var notice: String?
    @EnvironmentObject private var kit: KitState
    @State private var code = ""
    @State private var error = ""
    @State private var busy = false

    var body: some View {
        let u = kit.useCase
        Screen {
            if kit.server == .unreachable, let e = kit.serverError { LoadProblem(error: e) { Task { await kit.refreshServer() } } }
            Card {
                H1(kit.f(u.copy.host["title"]))
                Muted("Enter the host code (HOST_ACCESS_CODE in the kit server's .env).\(kit.hostCodeHint.map { " In demo mode it is \"\($0)\"." } ?? "")")
                if let notice { AlertBox(notice) }
                if !error.isEmpty { AlertBox(error, tone: .error) }
                Field(label: "Host code", text: $code, secure: true, contentType: .password, autocapitalize: false) { Task { await submit() } }
                KitButton(title: "Sign in", disabled: code.trimmingCharacters(in: .whitespaces).isEmpty, busy: busy) { Task { await submit() } }
            }
        }
        // Demo mode: the kit server tells the code ("demo"); fill it in, also when its answer comes after this screen opened.
        .onAppear { if code.isEmpty, let hint = kit.hostCodeHint { code = hint } }
        .onChange(of: kit.hostCodeHint) { hint in if code.isEmpty, let hint { code = hint } }
    }

    private func submit() async {
        error = ""
        busy = true
        do {
            try await kit.signIn(code)
        } catch {
            self.error = isHostAuth(error) ? "That host code is not right." : error.localizedDescription
            busy = false
        }
    }
}

private struct Dashboard: View {
    let code: String
    let onSignedOut: () -> Void
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t
    @State private var data: Overview?

    init(code: String, data: Overview?, onSignedOut: @escaping () -> Void) {
        self.code = code
        self.onSignedOut = onSignedOut
        _data = State(initialValue: data)
    }
    @State private var error: Error?
    @State private var actionError = ""
    @State private var note = ""

    var body: some View {
        Group {
            if let error, data == nil {
                Screen { LoadProblem(error: error) { Task { await load() } } }
            } else if let data {
                content(data)
            } else {
                Screen { Loading("Loading…") }
            }
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                KitButton(title: "Sign out", variant: .ghost, small: true, fill: false) { kit.signOut() }
            }
        }
        .polling(every: 5) { await load() }
    }

    private func load() async {
        do {
            data = try await kit.api.overview(code: code)
            error = nil
        } catch {
            if isHostAuth(error) {
                onSignedOut()
                kit.signOut()
            } else {
                self.error = error
            }
        }
    }

    private func act(_ work: () async throws -> Void, done: String? = nil) async {
        actionError = ""
        note = ""
        do {
            try await work()
            if let done { note = done }
            await load()
        } catch {
            actionError = error.localizedDescription
        }
    }

    @ViewBuilder private func content(_ data: Overview) -> some View {
        let u = kit.useCase
        let f = kit.f
        let canAdd = u.flow == .group || u.flow == .webinar
        Screen {
            // Use cases that need the Meet Hour Webinar plan in live mode say so (the web dashboard's plan badge).
            if u.plan == "webinar", let text = u.copy.plan["webinar"] { PlanBadge(text: f(text)) }
            Muted(data.mode == .demo ? "Demo mode: sample data and 10-minute test meetings." : "Live: meetings on your Meet Hour account.")
            if isUnreachable(error) { AlertBox("The kit server stopped answering. Still trying…", tone: .error) }
            if !actionError.isEmpty { AlertBox(actionError, tone: .error) }
            if !note.isEmpty { AlertBox(note) }

            if u.admit || !data.waiting.isEmpty {
                Card {
                    HStack(spacing: 10) {
                        H2(f(u.copy.host["waiting"]))
                        Badge(String(data.waiting.count), tone: .wait)
                    }
                    if data.waiting.isEmpty { Muted("Nobody is waiting.") }
                    ForEach(data.waiting, id: \.booking.id) { w in
                        ListRow(title: w.booking.name,
                                subtitle: "\(w.session.title) · \(formatTime(w.session.startsAt))\(w.booking.notes?.isEmpty == false ? "\n\(w.booking.notes!)" : "")") {
                            KitButton(title: f(u.copy.host["admit"]), small: true, fill: false) {
                                Task { await act({ _ = try await kit.api.admit(code: code, bookingId: w.booking.id) }, done: "\(w.booking.name) can join now.") }
                            }
                            KitButton(title: f(u.copy.host["join"]), variant: .ghost, small: true, fill: false) { start(w.session.id) }
                        }
                    }
                }
            }

            Card {
                H2(f(u.copy.host["upcoming"]))
                if data.upcoming.isEmpty { Muted(f(u.copy.host["empty"])) }
                ForEach(data.upcoming, id: \.session.id) { item in
                    let s = item.session
                    let unpaid = f(u.copy.pay["unpaid"] ?? "not paid")
                    let who = item.bookings.isEmpty ? "No \(u.guestLabel.lowercased())s yet"
                        : item.bookings.map { $0.name + ($0.paymentStatus == "unpaid" ? " (\(unpaid))" : "") }.joined(separator: ", ")
                    ListRow(title: s.title, subtitle: "\(formatTime(s.startsAt)) · \(s.durationMin) min · \(who)") {
                        if s.status == "live" { Badge("Live", tone: .live) }
                        // Live mode schedules the Meet Hour meeting as soon as the session exists.
                        if data.mode == .live && s.hasMeeting == true { Badge(f(u.copy.demo["scheduled"] ?? "Scheduled on Meet Hour")) }
                        KitButton(title: f(u.copy.host["join"]), small: true, fill: false) { start(s.id) }
                        if u.observer == true {
                            KitButton(title: f(u.copy.observer["button"] ?? "Observe silently"), variant: .ghost, small: true, icon: "eye", fill: false) {
                                router.push(.hostSession(id: s.id, observe: true))
                            }
                        }
                    }
                }
            }

            if canAdd {
                NewSessionCard(code: code) { title in Task { await act({}, done: "\(title) added.") } }
            } else {
                Card(tone: .surface) {
                    H2("Share your booking page")
                    Muted("\(u.guestLabel)s book in this app or on the web page (/book). You see them here as soon as they book\(u.admit ? " or check in" : "").")
                }
            }

            Card {
                H2("More")
                NavRow(icon: "sliders", title: "Meeting settings", subtitle: "Toolbar, colours, joining and video") { router.push(.hostSettings) }
                NavRow(icon: "zap", title: "Webhooks", subtitle: data.events.isEmpty ? "No events yet" : "\(data.events.count) recent events") { router.push(.hostWebhooks) }
                NavRow(icon: "users", title: "Contacts", subtitle: "Your Meet Hour contacts") { router.push(.hostContacts) }
                if u.pages.contains("recordings") {
                    NavRow(icon: "film", title: "Recordings", subtitle: "Recorded meetings") { router.push(.hostRecordings) }
                }
                if (kit.payments?.mode ?? u.payment?.mode) == "products" {
                    NavRow(icon: "shopping-bag", title: f(u.copy.shop["orders"] ?? "Orders"),
                           subtitle: data.orders.isEmpty ? f(u.copy.shop["empty"] ?? "No orders yet.") : "\(data.orders.count) recent orders") { router.push(.hostOrders) }
                }
            }
            Muted("Signed in on this device. Kit server: \(kit.api.baseUrl)", size: 13)
        }
    }

    private func start(_ sessionId: String) { router.push(.hostSession(id: sessionId, observe: false)) }
}

/// The plan a use case needs in live mode (accent-tinted, like the web's .badge.plan).
private struct PlanBadge: View {
    let text: String
    @Environment(\.t) private var t
    var body: some View {
        Text(noted: text).font(.system(size: 13, weight: .semibold)).foregroundColor(t.text)
            .padding(.horizontal, 10).padding(.vertical, 2)
            .background(Capsule().fill(Color(hex: mix(t.tokens.card, t.tokens.accent, 0.16))))
            .overlay(Capsule().stroke(Color(hex: mix(t.tokens.border, t.tokens.accent, 0.45)), lineWidth: 1))
            .fixedSize(horizontal: false, vertical: true)
    }
}

private struct NavRow: View {
    let icon: String
    let title: String
    let subtitle: String
    let action: () -> Void
    @Environment(\.t) private var t

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                IconTile(name: icon, size: 38)
                VStack(alignment: .leading, spacing: 0) {
                    Text(noted: title).font(.system(size: 16, weight: .semibold)).foregroundColor(t.text)
                    Text(noted: subtitle).font(.system(size: 14)).foregroundColor(t.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Icon(name: "chevron-right", color: t.muted)
            }
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 12).fill(t.card))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.border, lineWidth: 1))
        }
        .buttonStyle(PressedSurface())
        .accessibilityLabel(title)
        .accessibilityHint(subtitle)
    }
}

/// Add a class or webinar: title, day, time, length and seats.
private struct NewSessionCard: View {
    let code: String
    let onAdded: (String) -> Void
    @EnvironmentObject private var kit: KitState
    @Environment(\.t) private var t
    private let days = nextDays(14)
    private static let nextHour = Calendar.current.component(.hour, from: Date()) + 1
    @State private var title = ""
    @State private var day = ymd(nextDays(2)[nextHour >= 21 ? 1 : 0])
    @State private var minutes = min(max(nextHour, 8), 20) * 60
    @State private var duration: Int?
    @State private var seats: String?
    @State private var error = ""
    @State private var busy = false

    var body: some View {
        let u = kit.useCase
        let length = duration ?? u.session.durationMin
        let seatsText = Binding<String>(get: { seats ?? String(u.session.capacity) }, set: { seats = $0.filter(\.isNumber) })
        let clockText = String(format: "%02d:%02d", minutes / 60, minutes % 60)
        Card {
            H2("New \(u.session.noun)")
            if !error.isEmpty { AlertBox(error, tone: .error) }
            Field(label: "Title", text: $title, maxLength: 120)
            Text(noted: "Day").font(.system(size: 14, weight: .semibold)).foregroundColor(t.text)
            WrapLayout {
                ForEach(days, id: \.self) { d in
                    let parts = dayParts(d)
                    Chip(label: parts.day, sub: parts.weekday, selected: day == ymd(d), minWidth: 70) { day = ymd(d) }
                }
            }
            StepperControl(label: "Starts at", value: minutes, display: clockText, step: 15, min: 0, max: 23 * 60 + 45) { minutes = $0 }
            StepperControl(label: "Length (minutes)", value: length, step: 15, min: 15, max: 480) { duration = $0 }
            Field(label: "Seats", text: seatsText, keyboard: .numberPad, maxLength: 5)
            Muted("Times on this device's clock.", size: 14)
            KitButton(title: "Add \(u.session.noun)", busy: busy) { Task { await add(length: length, seats: Int(seatsText.wrappedValue) ?? 1) } }
        }
    }

    private func add(length: Int, seats: Int) async {
        error = ""
        let parts = day.split(separator: "-").compactMap { Int($0) }
        var c = DateComponents()
        c.year = parts.count > 0 ? parts[0] : nil
        c.month = parts.count > 1 ? parts[1] : nil
        c.day = parts.count > 2 ? parts[2] : nil
        c.hour = minutes / 60
        c.minute = minutes % 60
        let clean = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty { error = "Enter a title."; return }
        guard let startsAt = Calendar.current.date(from: c), startsAt > Date() else { error = "Pick a start time in the future."; return }
        busy = true
        defer { busy = false }
        do {
            _ = try await kit.api.createSession(code: code, NewSession(title: clean, startsAt: isoString(startsAt), durationMin: length, capacity: max(1, seats)))
            onAdded(clean)
            title = ""
        } catch {
            self.error = error.localizedDescription
        }
    }
}
