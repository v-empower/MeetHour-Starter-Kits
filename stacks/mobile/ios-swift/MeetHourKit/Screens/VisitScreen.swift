// The guest's meeting: asks the kit API for a join token (POST /bookings/{id}/join) and opens it full screen with the
// Meet Hour SDK. Not admitted (or not paid) yet: back to the waiting room. Leaving: the ended screen.
import SwiftUI

struct VisitScreen: View {
    let id: String
    let tokenParam: String?
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @State private var join: Join?
    @State private var problem: KitApiError?
    @State private var token: String?

    var body: some View {
        let u = kit.useCase
        Group {
            if let problem {
                Screen { JoinProblem(error: problem, onRetry: { Task { await load() } }).padding(.top, 24) }
            } else if let join {
                MeetingView(join: join, title: kit.f(u.copy.visit["title"]), leaveLabel: kit.f(u.copy.visit["leave"] ?? "Leave"),
                            shop: (kit.payments?.mode ?? u.payment?.mode) == "products") { _ in
                    router.replace(.ended(who: "guest", id: id, token: token))
                }
                .preferredColorScheme(.dark)
            } else {
                MeetingLoading(text: "Getting your \(u.session.noun) ready…")
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .task { if join == nil && problem == nil { await load() } }
    }

    private func load() async {
        problem = nil
        let bookingToken = tokenParam ?? kit.store.bookingToken(id)
        token = bookingToken
        do {
            join = try await kit.api.join(id, token: bookingToken).join
        } catch {
            let err = error as? KitApiError ?? KitApiError(message: error.localizedDescription, code: "unknown", status: 0, url: "")
            if err.code == "not_admitted" || err.isPaymentRequired {
                router.replace(.waiting(id: id, token: bookingToken))
            } else {
                problem = err
            }
        }
    }
}

/// The plain "getting ready" view before a meeting opens.
struct MeetingLoading: View {
    let text: String
    @Environment(\.t) private var t
    var body: some View {
        VStack { Loading(text) }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(t.bg.ignoresSafeArea())
    }
}

/// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
struct EndedScreen: View {
    let who: String
    let id: String?
    let token: String?
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.t) private var t

    var body: some View {
        let u = kit.useCase
        let host = who == "host"
        Screen {
            Card(spacing: 14) {
                Icon(name: "check", size: 26, color: t.link)
                    .frame(width: 52, height: 52)
                    .background(Circle().fill(t.primarySoft))
                H1(kit.f(u.copy.visit["ended"]))
                Muted(host ? "You left the \(u.session.noun). \(u.guestLabel)s who are still in it can carry on until it ends."
                      : "You can close the app, or book another \(u.session.noun).")
                if host {
                    KitButton(title: "Back to the dashboard") { router.dismissToHost() }
                } else {
                    KitButton(title: "Back to home") { router.home() }
                    if let id {
                        KitButton(title: "Rejoin", variant: .ghost, icon: "video") { router.replace(.visit(id: id, token: token)) }
                    }
                    if hasBooking(u) {
                        KitButton(title: kit.f(u.copy.cta), variant: .ghost) { router.replace(.book) }
                    }
                }
            }
            .padding(.top, 48)
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
    }
}

/// The host's side of a session: joins as moderator (admits from the lobby, can end the meeting for everyone), or,
/// on quality review kits, as a silent observer.
struct HostSessionScreen: View {
    let id: String
    let observe: Bool
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @State private var join: Join?
    @State private var problem: KitApiError?

    var body: some View {
        let u = kit.useCase
        let copy = u.copy.observer
        Group {
            if let problem {
                Screen { JoinProblem(error: problem, onRetry: { Task { await load() } }, backTo: .host).padding(.top, 24) }
            } else if let join {
                MeetingView(join: join,
                            title: observe ? kit.f(copy["title"] ?? "Observing") : "\(u.hostLabel) view",
                            note: observe ? kit.f(join.observerVisible == true ? copy["visible"] ?? "Demo: the observer is visible to others." : copy["hint"] ?? "You watch without being shown.") : nil) { _ in
                    router.replace(.ended(who: "host", id: nil, token: nil))
                }
                .preferredColorScheme(.dark)
            } else {
                MeetingLoading(text: "Starting…")
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .task { if join == nil && problem == nil { await load() } }
    }

    private func load() async {
        problem = nil
        guard let code = kit.hostCode else {
            router.dismissToHost()
            return
        }
        do {
            join = observe
                ? try await kit.api.observe(code: code, sessionId: id, name: nil).join
                : try await kit.api.hostJoin(code: code, sessionId: id, name: kit.useCase.hostLabel).join
        } catch {
            if isHostAuth(error) {
                kit.signOut()
                router.dismissToHost()
                return
            }
            problem = error as? KitApiError ?? KitApiError(message: error.localizedDescription, code: "unknown", status: 0, url: "")
        }
    }
}
