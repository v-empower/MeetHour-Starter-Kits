// App frame: the kit (theme, texts, API) for every screen, light or dark with the system, and the screen stack.
import MeetHourSDK
import SwiftUI

@main
struct MeetHourKitApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var kit = KitState()
    @StateObject private var router = Router()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(kit)
                .environmentObject(router)
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // The Meet Hour SDK sets itself up here (as in the SDK's Swift example).
        _ = MeetHour.sharedInstance().application(application, didFinishLaunchingWithOptions: launchOptions ?? [:])
        return true
    }
}

struct RootView: View {
    @EnvironmentObject private var kit: KitState
    @EnvironmentObject private var router: Router
    @Environment(\.colorScheme) private var scheme
    @Environment(\.scenePhase) private var phase

    var body: some View {
        let tokens = kit.tokens(for: scheme)
        let palette = Palette(tokens: tokens)
        ZStack {
            NavigationStack(path: $router.path) {
                HomeScreen()
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .principal) { Brand() }
                        ToolbarItem(placement: .navigationBarTrailing) { HostButton() }
                    }
                    .kitHeader(palette)
                    .navigationDestination(for: Route.self) { route in
                        screen(route)
                            .kitHeader(palette)
                            .environment(\.t, palette)
                    }
                    .navigationTitle("Home")
            }
            .tint(palette.text)

            if !kit.booted {
                // A plain cover for the moment it takes the kit server to say which theme this kit has (no flash of the
                // bundled theme when the server's .env picks another one).
                ZStack {
                    Color(hex: scheme == .dark ? "#0b0f14" : "#ffffff").ignoresSafeArea()
                    ProgressView().tint(Color(hex: scheme == .dark ? "#e5e7eb" : "#475569")).accessibilityLabel("Loading")
                }
                .transition(.opacity)
            }
        }
        .environment(\.t, palette)
        .animation(.easeOut(duration: 0.2), value: kit.booted)
        .task {
            async let timeout: Void = kit.bootTimeout()
            await kit.refreshServer()
            await timeout
        }
        .onChange(of: phase) { next in
            // Back in the app: ask again (the server may have started, or its .env theme may have changed).
            if next == .active && kit.booted { Task { await kit.refreshServer() } }
        }
        .onOpenURL { url in
            if let route = Route(url: url) { router.path = [route] }
        }
    }

    @ViewBuilder private func screen(_ route: Route) -> some View {
        let u = kit.useCase
        let f = kit.f
        switch route {
        case .book: BookScreen().navigationTitle(f(u.flow == .queue ? u.copy.cta : u.copy.book["title"]))
        case .waiting(let id, let token): WaitingScreen(id: id, tokenParam: token).navigationTitle(f("Your {noun}"))
        case .visit(let id, let token): VisitScreen(id: id, tokenParam: token)
        case .ended(let who, let id, let token): EndedScreen(who: who, id: id, token: token)
        case .host: HostDashboard().navigationTitle(f(u.copy.host["title"]))
        case .hostSettings: MeetingSettingsScreen().navigationTitle("Meeting settings")
        case .hostWebhooks: WebhooksScreen().navigationTitle("Webhooks")
        case .hostContacts: HostListScreen(kind: .contacts).navigationTitle("Contacts")
        case .hostRecordings: HostListScreen(kind: .recordings).navigationTitle("Recordings")
        case .hostOrders: OrdersScreen().navigationTitle(f(u.copy.shop["orders"] ?? "Orders"))
        case .hostSession(let id, let observe): HostSessionScreen(id: id, observe: observe)
        }
    }
}

extension View {
    /// The header in the theme's colours: background = page background, bold title in the text colour, back buttons
    /// without the previous screen's title.
    func kitHeader(_ t: Palette) -> some View {
        self
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(t.bg, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarRole(.editor)
    }
}
