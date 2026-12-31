// App-wide state: the kit (theme, use case, name), the kit API client, what the kit server said about itself
// (/api/kit/config) and the host's sign-in.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// bundled in the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
import Foundation
import SwiftUI

enum ServerState { case loading, ok, unreachable, error }

@MainActor
final class KitState: ObservableObject {
    let catalog: Catalog
    let config: KitConfig
    let apiBase: String
    let api: KitClient
    let store: KeychainStore

    @Published private(set) var kit: Kit
    /// True once the kit server answered (or did not, within a moment): screens show the server's theme from then on.
    @Published private(set) var booted = false
    /// Where the theme and texts come from right now: the kit server, or the copy bundled in the app.
    @Published private(set) var source: Source = .bundled
    /// What the kit server said: demo or live mode, the demo host code, how it takes payments.
    @Published private(set) var mode: Mode?
    @Published private(set) var hostCodeHint: String?
    @Published private(set) var payments: Payments?
    @Published private(set) var server: ServerState = .loading
    @Published private(set) var serverError: KitApiError?
    /// The signed-in host code; nil when signed out.
    @Published private(set) var hostCode: String?

    enum Source { case server, bundled }

    var theme: Theme { kit.theme }
    var useCase: UseCase { kit.useCase }
    var appName: String { kit.appName }
    var f: Filler { Filler(kit.useCase) }

    init(catalog: Catalog = Bundled.catalog(), config: KitConfig = Bundled.config(), store: KeychainStore = .shared, session: URLSession = .shared) {
        self.catalog = catalog
        self.config = config
        self.store = store
        // kit.config.json "apiUrl" (your computer's address for a phone), else the simulator's host on "apiPort".
        apiBase = resolveApiBase(config.apiUrl, port: config.apiPort)
        api = KitClient(baseUrl: apiBase, session: session)
        kit = KitResolver.kit(catalog, config)
        hostCode = store.hostCode
    }

    /// Ask the kit server which theme and use case this kit has. Called at start and whenever the app comes back.
    func refreshServer() async {
        do {
            adopt(try await api.config())
        } catch {
            let err = error as? KitApiError
                ?? KitApiError(message: error.localizedDescription, code: "network", status: 0, url: "\(apiBase)/api/kit/config")
            server = err.isUnreachable ? .unreachable : .error
            serverError = err
        }
        booted = true
    }

    /// Take what the kit server said (GET /api/kit/config): its theme, use case and name win over the bundled copy.
    func adopt(_ answer: ServerConfig) {
        if let fromServer = KitResolver.fromServer(theme: answer.theme, useCase: answer.useCase, appName: answer.appName) {
            if fromServer != kit { kit = fromServer }
            source = .server
        }
        mode = answer.mode
        hostCodeHint = answer.hostCodeHint
        payments = answer.payments
        server = .ok
        serverError = nil
        booted = true
    }

    /// Do not keep the first screen waiting for a server that is down: after a moment, show the bundled kit.
    func bootTimeout() async {
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        booted = true
    }

    func signIn(_ code: String) async throws {
        let clean = code.trimmingCharacters(in: .whitespacesAndNewlines)
        _ = try await api.hostLogin(code: clean) // 401 host_auth when wrong
        store.setHostCode(clean)
        hostCode = clean
    }

    func signOut() {
        store.clearHostCode()
        hostCode = nil
    }

    func tokens(for scheme: ColorScheme) -> Tokens {
        let all = ThemeTokensCache.shared.tokens(kit.theme.colors)
        return scheme == .dark ? all.dark : all.light
    }
}

/// Tokens are a little maths per theme; work them out once.
final class ThemeTokensCache {
    static let shared = ThemeTokensCache()
    private var cache: [ThemeColors: (light: Tokens, dark: Tokens)] = [:]
    func tokens(_ colors: ThemeColors) -> (light: Tokens, dark: Tokens) {
        if let hit = cache[colors] { return hit }
        let made = MeetHourKit.tokens(colors)
        cache[colors] = made
        return made
    }
}
