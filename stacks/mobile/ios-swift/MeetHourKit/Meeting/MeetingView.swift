// The Meet Hour meeting with the official iOS SDK (MeetHourSDK › MeetHourView), under a slim bar with the title and a
// Leave button (the web kit's meeting bar). The options come from the kit API's join answer (JoinOptions.swift);
// leaving, from the bar or from the meeting's own hang-up button, calls onEnd.
import SwiftUI
import MeetHourSDK

struct MeetingView: View {
    let join: Join
    let title: String
    var leaveLabel = "Leave"
    /// A line under the title (the observer's "You watch without being shown.").
    var note: String?
    /// Products use cases (live shopping, fundraising): a Shop button opens the shop over the meeting.
    var shop = false
    let onEnd: (_ error: String?) -> Void

    @EnvironmentObject private var kit: KitState
    @StateObject private var controller = MeetingController()
    @State private var joined = false
    @State private var slow = false
    @State private var shopOpen = false

    var body: some View {
        // The bar sits above the meeting, not over it: the SDK takes all touches inside its own view.
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(noted: title).font(.system(size: 16, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        .accessibilityAddTraits(.isHeader)
                    if let endsAt = demoEndsAt(join) {
                        Text(noted: "Demo meeting · ends \(clock(endsAt))").font(.system(size: 13)).foregroundColor(Color(hex: "#cbd5e1"))
                    } else if !joined {
                        Text(noted: slow ? "This is taking longer than usual…" : "Connecting…").font(.system(size: 13)).foregroundColor(Color(hex: "#cbd5e1"))
                    }
                    if let note { Text(noted: note).font(.system(size: 13)).foregroundColor(Color(hex: "#cbd5e1")) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if shop {
                    Button { shopOpen = true } label: {
                        Icon(name: kit.useCase.key == "fundraising" ? "heart" : "shopping-bag", size: 18, color: .white)
                            .frame(width: 38, height: 36)
                            .background(RoundedRectangle(cornerRadius: 10).fill(Color.white.opacity(0.14)))
                    }
                    .accessibilityLabel(fillWith(kit.useCase.copy.shop["title"], [:]))
                }
                Button {
                    controller.hangUp()
                    end(nil)
                } label: {
                    Text(noted: leaveLabel).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                        .padding(.horizontal, 14).padding(.vertical, 8)
                        .background(RoundedRectangle(cornerRadius: 10).fill(Color(hex: "#dc2626")))
                }
                .accessibilityLabel(leaveLabel)
            }
            .padding(.horizontal, 16)
            .padding(.top, 6)
            .padding(.bottom, 8)
            .background(Color(hex: "#0b1220"))

            MeetHourMeeting(options: meetHourOptions(join), controller: controller, onJoined: { joined = true }, onTerminated: { end($0) })
        }
        .background(Color(hex: "#0b1220").ignoresSafeArea())
        .sheet(isPresented: $shopOpen) { ShopSheet(prefillName: join.displayName) }
        .task {
            try? await Task.sleep(nanoseconds: 20_000_000_000)
            slow = true
        }
    }

    private func end(_ error: String?) {
        guard !controller.ended else { return }
        controller.ended = true
        onEnd(error)
    }
}

/// The shop over the meeting, in the app's own colours (the meeting screen itself is always dark).
private struct ShopSheet: View {
    let prefillName: String
    @EnvironmentObject private var kit: KitState
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        let palette = Palette(tokens: kit.tokens(for: scheme))
        NavigationStack {
            ScrollView {
                ShopPanel(compact: true, prefillName: prefillName).padding(20)
            }
            .background(palette.bg.ignoresSafeArea())
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .kitHeader(palette)
        }
        .environment(\.t, palette)
        .tint(palette.text)
    }
}

/// Keeps the SDK view so the Leave button can hang up.
final class MeetingController: ObservableObject {
    weak var view: MeetHourView?
    var ended = false
    func hangUp() { view?.hangUp() }
}

/// MeetHourView in SwiftUI. It joins once, when it is created: the join answer does not change while it is on screen.
struct MeetHourMeeting: UIViewRepresentable {
    let options: MeetHourOptions
    let controller: MeetingController
    let onJoined: () -> Void
    let onTerminated: (String?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onJoined: onJoined, onTerminated: onTerminated) }

    func makeUIView(context: Context) -> MeetHourView {
        let view = MeetHourView()
        view.delegate = context.coordinator
        controller.view = view
        let o = options
        let conference = MeetHourConferenceOptions.fromBuilder { b in
            b.serverURL = o.serverURL
            b.room = o.room
            b.token = o.token.isEmpty ? nil : o.token
            b.pcode = o.pcode.isEmpty ? nil : o.pcode
            b.subject = o.subject
            b.userInfo = MeetHourUserInfo(displayName: o.displayName, andEmail: o.email, andAvatar: nil)
            b.welcomePageEnabled = false
            b.prejoinPageEnabled = o.prejoinPageEnabled
            b.disableInviteFunctions = o.disableInviteFunctions
            for (flag, value) in o.featureFlags { b.setFeatureFlag(flag, withBoolean: value) }
        }
        view.join(conference)
        return view
    }

    func updateUIView(_ uiView: MeetHourView, context: Context) {
        context.coordinator.onJoined = onJoined
        context.coordinator.onTerminated = onTerminated
    }

    static func dismantleUIView(_ uiView: MeetHourView, coordinator: Coordinator) {
        uiView.delegate = nil
        uiView.leave()
    }

    final class Coordinator: NSObject, MeetHourViewDelegate {
        var onJoined: () -> Void
        var onTerminated: (String?) -> Void

        init(onJoined: @escaping () -> Void, onTerminated: @escaping (String?) -> Void) {
            self.onJoined = onJoined
            self.onTerminated = onTerminated
        }

        func conferenceJoined(_ data: [AnyHashable: Any]!) {
            DispatchQueue.main.async { self.onJoined() }
        }

        func conferenceTerminated(_ data: [AnyHashable: Any]!) {
            let error = data?["error"].map { "\($0)" }
            DispatchQueue.main.async { self.onTerminated(error) }
        }
    }
}
