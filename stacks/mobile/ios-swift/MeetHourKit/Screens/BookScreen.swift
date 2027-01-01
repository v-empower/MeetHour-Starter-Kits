// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
import SwiftUI

struct BookScreen: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t

    private let days = nextWeekdays(7)
    private let deviceZone = TimeZone.current.identifier
    @State private var day = ymd(nextWeekdays(1)[0])
    @State private var slots: [Slot]?
    @State private var timezone: String?
    @State private var sessions: [Session]?
    @State private var pick = ""
    @State private var name = ""
    @State private var email = ""
    @State private var notes = ""
    @State private var loadError: Error?
    @State private var error = ""
    @State private var busy = false
    @State private var previewed = false

    private static let emailPattern = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$"

    init(preview: (slots: [Slot]?, sessions: [Session]?)? = nil) {
        _slots = State(initialValue: preview?.slots)
        _sessions = State(initialValue: preview?.sessions)
        _pick = State(initialValue: preview?.sessions?.first { $0.seatsLeft > 0 }?.id ?? "")
        _previewed = State(initialValue: preview != nil)
    }

    var body: some View {
        let u = kit.useCase
        let copy = u.copy.book
        let f = kit.f
        Screen {
            // The screen title is in the header (the use case's booking title).
            Muted(f(copy["intro"]))
            if let loadError { LoadProblem(error: loadError) { Task { await load() } } }
            picker
            Card {
                if !error.isEmpty { AlertBox(error, tone: .error) }
                Field(label: f(copy["name"]), text: $name, contentType: .name, maxLength: 60)
                Field(label: f(copy["email"]), text: $email, keyboard: .emailAddress, contentType: .emailAddress, autocapitalize: false)
                if let notesLabel = copy["notes"] {
                    Field(label: f(notesLabel), text: $notes, multiline: true, maxLength: 500)
                }
                KitButton(title: busy ? "Please wait…" : f(copy["submit"]), busy: busy) { Task { await submit() } }
            }
        }
        .task(id: day) { if !previewed { await load() } else { previewed = false } }
    }

    @ViewBuilder private var picker: some View {
        let u = kit.useCase
        let copy = u.copy.book
        let f = kit.f
        switch u.flow {
        case .oneToOne:
            Card {
                H2(f(copy["slots"]))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(days, id: \.self) { d in
                            let parts = dayParts(d)
                            Chip(label: parts.day, sub: parts.weekday, selected: day == ymd(d), minWidth: 76) {
                                day = ymd(d)
                                pick = ""
                            }
                        }
                    }
                    .padding(.bottom, 2)
                }
                .accessibilityLabel("Day")
                if let slots {
                    if slots.isEmpty {
                        Muted(f(copy["noSlots"]))
                    } else {
                        WrapLayout {
                            ForEach(slots, id: \.startsAt) { s in
                                let time = formatClock(s.startsAt)
                                Chip(label: time, selected: pick == s.startsAt, disabled: !s.available, strike: !s.available, minWidth: 84,
                                     accessibility: "\(time)\(s.available ? "" : ", taken")") { pick = s.startsAt }
                            }
                        }
                        .accessibilityLabel("Time")
                    }
                } else if loadError == nil {
                    Loading("Loading…")
                }
                let other = timezone.map { $0 != deviceZone ? " The \(u.hostLabel.lowercased()) works in \($0)." : "" } ?? ""
                Muted("Times in your time zone (\(deviceZone)).\(other)", size: 14)
            }
        case .group, .webinar:
            Card {
                H2(f(u.session.nounPlural))
                if let sessions {
                    if sessions.isEmpty {
                        Muted("Nothing scheduled yet.")
                    } else {
                        VStack(spacing: 10) {
                            ForEach(sessions) { s in sessionRow(s) }
                        }
                    }
                } else if loadError == nil {
                    Loading("Loading…")
                }
            }
        case .queue:
            EmptyView()
        }
    }

    private func sessionRow(_ s: Session) -> some View {
        let copy = kit.useCase.copy.book
        let f = kit.f
        let selected = pick == s.id
        let seats = s.seatsLeft > 0 ? f(copy["seats"] ?? "{count} seats left", ["count": String(s.seatsLeft)]) : f(copy["full"] ?? "Full")
        return Button { pick = s.id } label: {
            FlexRow(minLead: 160) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(noted: s.title).font(.system(size: 16, weight: .semibold)).foregroundColor(t.text).multilineTextAlignment(.leading)
                    Text(noted: "\(formatTime(s.startsAt)) · \(s.durationMin) min").font(.system(size: 14)).foregroundColor(t.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Badge(s.status == "live" ? "Live · \(seats)" : seats, tone: s.status == "live" ? .live : s.seatsLeft > 0 ? .neutral : .wait)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 12).fill(selected ? t.primarySoft : t.card))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(selected ? t.primary : t.border, lineWidth: selected ? 2 : 1))
            .opacity(s.seatsLeft > 0 ? 1 : 0.55)
        }
        .buttonStyle(PressedSurface())
        .disabled(s.seatsLeft == 0)
        .accessibilityLabel("\(s.title), \(formatTime(s.startsAt)), \(s.durationMin) minutes, \(seats)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func load() async {
        loadError = nil
        do {
            switch kit.useCase.flow {
            case .oneToOne:
                slots = nil
                let r = try await kit.api.slots(date: day)
                slots = r.slots
                timezone = r.timezone
            case .group, .webinar:
                let r = try await kit.api.sessions()
                sessions = r.sessions
                if pick.isEmpty { pick = r.sessions.first { $0.seatsLeft > 0 }?.id ?? "" }
            case .queue:
                break
            }
        } catch {
            loadError = error
        }
    }

    private func submit() async {
        let flow = kit.useCase.flow
        error = ""
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        if flow != .queue && pick.isEmpty { error = flow == .oneToOne ? "Please pick a time." : "Please pick a session."; return }
        if cleanName.isEmpty { error = "Please enter your name."; return }
        if (flow != .queue || !cleanEmail.isEmpty) && cleanEmail.range(of: Self.emailPattern, options: .regularExpression) == nil {
            error = "Please enter a valid e-mail address."
            return
        }
        busy = true
        do {
            let r = try await kit.api.book(NewBooking(
                name: cleanName, email: cleanEmail, notes: notes.trimmingCharacters(in: .whitespacesAndNewlines),
                startsAt: flow == .oneToOne ? pick : nil,
                sessionId: flow == .group || flow == .webinar ? pick : nil))
            kit.store.saveBooking(SavedBooking(id: r.booking.id, title: r.session.title, startsAt: r.session.startsAt, durationMin: r.session.durationMin), token: r.guestToken)
            router.replace(.waiting(id: r.booking.id, token: r.guestToken))
        } catch {
            busy = false
            if isUnreachable(error) { loadError = error } else { self.error = error.localizedDescription }
            // A taken slot or a full session: show the fresh picture.
            if let code = (error as? KitApiError)?.code, code == "taken" || code == "full" { await load() }
        }
    }
}
