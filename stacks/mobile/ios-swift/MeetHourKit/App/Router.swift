// Navigation: a NavigationStack path of screens, with the same moves as the React Native app's router (push, replace,
// back to a screen already open). Screens are named after the web kit's pages ('/book', '/visit/<id>', '/host' ...).
import SwiftUI

enum Route: Hashable {
    case book
    case waiting(id: String, token: String?)
    case visit(id: String, token: String?)
    case ended(who: String, id: String?, token: String?)
    case host
    case hostSettings
    case hostWebhooks
    case hostContacts
    case hostRecordings
    case hostOrders
    case hostSession(id: String, observe: Bool)

    /// Deep links: meethourkit://book, meethourkit://waiting/<id>?t=<token>, meethourkit://host/settings ...
    init?(url: URL) {
        guard url.scheme == "meethourkit" else { return nil }
        let parts = ([url.host].compactMap { $0 } + url.pathComponents.filter { $0 != "/" })
        let token = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "t" }?.value
        switch (parts.first, parts.count > 1 ? parts[1] : nil) {
        case ("book", _): self = .book
        case ("waiting", let id?): self = .waiting(id: id, token: token)
        case ("visit", let id?): self = .visit(id: id, token: token)
        case ("host", "settings"): self = .hostSettings
        case ("host", "webhooks"): self = .hostWebhooks
        case ("host", "contacts"): self = .hostContacts
        case ("host", "recordings"): self = .hostRecordings
        case ("host", "orders"): self = .hostOrders
        case ("host", nil): self = .host
        default: return nil
        }
    }

    var isHost: Bool {
        if case .host = self { return true }
        return false
    }
}

@MainActor
final class Router: ObservableObject {
    @Published var path: [Route] = []

    func push(_ route: Route) { path.append(route) }

    func replace(_ route: Route) {
        var next = path
        if !next.isEmpty { next.removeLast() }
        next.append(route)
        path = next
    }

    /// Home (the root).
    func home() { path = [] }

    /// Back to the host dashboard if it is open (dropping the screens above it), else to it as a new screen.
    func dismissToHost() {
        if let i = path.lastIndex(where: \.isHost) { path = Array(path.prefix(i + 1)) }
        else { replace(.host) }
    }

    func back() { if !path.isEmpty { path.removeLast() } }
}
