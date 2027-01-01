// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Paid bookings show the payment step first. Checks
// every 4 seconds while it is on screen.
import SwiftUI

struct WaitingScreen: View {
    let id: String
    let tokenParam: String?
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t

    /// nil while it is read from the keychain; "" when this device has no token for the booking.
    @State private var token: String?
    @State private var data: BookingAnswer?
    @State private var error: Error?
    @State private var actionError = ""
    @State private var busy = false
    @State private var opened = false

    init(id: String, tokenParam: String?, preview: BookingAnswer? = nil) {
        self.id = id
        self.tokenParam = tokenParam
        _data = State(initialValue: preview)
        _token = State(initialValue: preview != nil ? tokenParam : nil)
    }

    var body: some View {
        let u = kit.useCase
        Group {
            if token == "" {
                Screen {
                    Card {
                        H2("This \(u.session.noun) is not on this device")
                        Muted("Book again, or open the \(u.session.noun) on the device you booked it with.")
                        KitButton(title: "Back to home", variant: .ghost) { router.home() }
                    }
                }
            } else if let error, data == nil {
                if (error as? KitApiError)?.status == 404 {
                    Screen {
                        Card {
                            H2("This booking was not found")
                            Muted("It may have been removed on the kit server. You can book again.")
                            KitButton(title: "Back to home", variant: .ghost) { router.home() }
                        }
                    }
                } else {
                    Screen { LoadProblem(error: error) { Task { await refresh() } } }
                }
            } else if let data {
                content(data)
            } else {
                Screen { Loading("Loading…") }
            }
        }
        .onAppear {
            if token == nil { token = tokenParam ?? kit.store.bookingToken(id) ?? "" }
        }
        .polling(every: 4, enabled: token != nil && token != "") { await refresh() }
    }

    private func fill(_ s: String?) -> String {
        kit.f(s, ["time": data.map { formatTime($0.session.startsAt) } ?? "", "title": data?.session.title ?? ""])
    }

    @ViewBuilder private func content(_ d: BookingAnswer) -> some View {
        let u = kit.useCase
        let copy = u.copy.waiting
        let status = d.booking.status
        let waiting = status == "waiting"
        let admitted = status == "admitted" || status == "joined"
        let unpaid = d.booking.paymentStatus == "unpaid"
        Screen {
            if isUnreachable(error) { AlertBox("The kit server stopped answering. Still trying…", tone: .error) }
            Card(spacing: 12) {
                if unpaid, let payments = kit.payments {
                    // A paid booking (paid sessions, marketplace): pay first, then join.
                    H1(fill(u.copy.book["done"]))
                    PaymentStep(bookingId: id, token: token, amount: d.booking.amount ?? payments.price ?? 0,
                                currency: d.booking.currency ?? payments.currency, provider: payments.provider) { updated in
                        if let updated { data?.booking = updated }
                        await refresh()
                    }
                } else if u.admit {
                    H1(fill(copy["title"]))
                    if waiting { Pulse() }
                    Muted(admitted ? (status == "joined" ? "You joined this \(u.session.noun) earlier." : fill(copy["admitted"]))
                          : waiting ? fill(copy["text"]) : fill(u.copy.book["doneText"]))
                    if admitted {
                        KitButton(title: status == "joined" ? "Join again" : fill(copy["admitted"])) { openMeeting() }
                    } else if waiting {
                        Badge(fill(copy["title"]), tone: .wait)
                    } else {
                        KitButton(title: fill(copy["checkin"]), busy: busy) { Task { await checkin() } }
                    }
                } else {
                    H1(fill(u.copy.book["done"]))
                    Muted(fill(u.copy.book["doneText"]))
                    if d.session.status == "live" { Badge("Live now", tone: .live) }
                    KitButton(title: fill(copy["checkin"])) { openMeeting() }
                }
                // Demo mode schedules nothing ahead: the room is made when the first person joins.
                if kit.mode == .demo, let note = u.copy.demo["booked"] { TestPaymentNote(text: note).padding(.top, 4) }
                if !actionError.isEmpty { AlertBox(actionError, tone: .error) }
            }
            Card {
                H2(d.session.title)
                KeyValue(rows: [
                    ("When", formatTime(d.session.startsAt)),
                    ("Length", "\(d.session.durationMin) min"),
                    ("Name", d.booking.name),
                ])
                if let paymentStatus = d.booking.paymentStatus, paymentStatus != "none" {
                    HStack(alignment: .center, spacing: 14) {
                        Text(noted: fill(u.copy.pay["title"])).font(KitFont.hint()).foregroundColor(t.muted).frame(width: 72, alignment: .leading)
                        Badge(unpaid ? fill(u.copy.pay["unpaid"]) : fill(u.copy.pay["paid"]), tone: unpaid ? .wait : .live)
                    }
                }
                if !u.copy.tips.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(u.copy.tips, id: \.self) { tip in BodyText("•  \(tip)", size: 15) }
                    }
                    .padding(.top, 6)
                }
                Muted("This \(u.session.noun) is saved on this device: open it again from the home screen.", size: 14)
            }
        }
    }

    private func openMeeting() {
        guard !opened else { return }
        opened = true
        router.replace(.visit(id: id, token: token?.isEmpty == false ? token : nil))
    }

    private func refresh() async {
        guard let token, !token.isEmpty else { return }
        do {
            let d = try await kit.api.booking(id, token: token)
            data = d
            error = nil
            // Admitted (and paid when it has to be): straight in. Already joined once (back from the meeting): the button.
            if kit.useCase.admit && d.booking.status == "admitted" && d.booking.paymentStatus != "unpaid" { openMeeting() }
        } catch {
            self.error = error
            if (error as? KitApiError)?.status == 404 { kit.store.forgetBooking(id) }
        }
    }

    private func checkin() async {
        actionError = ""
        busy = true
        defer { busy = false }
        do {
            _ = try await kit.api.checkin(id, token: token)
            await refresh()
        } catch {
            actionError = error.localizedDescription
        }
    }
}
