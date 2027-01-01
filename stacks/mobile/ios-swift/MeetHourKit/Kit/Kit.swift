// The kit this app is: theme and use case from kit.config.json, read from kit/catalog.json (the 22 Meet Hour dashboard
// themes and the use cases with their texts). Both files are written by the kit generator (scripts/create-kit.mjs) and
// copied into the app bundle when it is built. The bundled copy renders the first screen at once; the kit server's
// /api/kit/config replaces it when it answers, so the app always follows the backend's theme and use case
// (KIT_THEME / KIT_USE_CASE included).
import Foundation

/// A [title, text] pair from the catalog (features, steps).
struct Pair: Codable, Hashable {
    let title: String
    let text: String

    init(_ title: String, _ text: String) {
        self.title = title
        self.text = text
    }

    init(from decoder: Decoder) throws {
        let parts = try decoder.singleValueContainer().decode([String].self)
        title = parts.first ?? ""
        text = parts.count > 1 ? parts[1] : ""
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode([title, text])
    }
}

struct ThemeColors: Codable, Hashable {
    var primary: String
    var primary_hover: String
    var dark: String
    var accent: String
    var on_primary: String?
}

struct ThemeTexts: Codable, Hashable {
    var title: String
    var text1: String
    var text2: String
    var features_title: String
    var features_text: String
    var video_title: String
    var video_text: String
    var features: [Pair]
    var videofeatures: [Pair]
}

struct Theme: Codable, Hashable {
    var key: String
    var name: String
    var group: String?
    var summary: String
    var tagline: String
    var icon: String
    var colors: ThemeColors
    var photo: String
    var photoUrl: String?
    var defaultUseCase: String?
    var logo: String?
    var texts: ThemeTexts
    var featureIcons: [String]
    var videoFeatureIcons: [String]
}

/// The use case's texts. `waiting` mixes texts and a list of tips, so the tips are kept apart.
struct Copy: Codable, Hashable {
    var cta: String
    var steps: [Pair]
    var book: [String: String]
    var waiting: [String: String]
    var tips: [String]
    var visit: [String: String]
    var host: [String: String]
    // Contract 1.1: payment step, shop panel, silent observer, plan badge.
    var pay: [String: String]
    var shop: [String: String]
    var observer: [String: String]
    var plan: [String: String]
    /// Demo mode notes: nothing is scheduled ahead ("booked"), and the live-mode "Scheduled on Meet Hour" badge.
    var demo: [String: String]

    private enum Keys: String, CodingKey { case cta, steps, book, waiting, visit, host, pay, shop, observer, plan, demo }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        cta = try c.decode(String.self, forKey: .cta)
        steps = try c.decodeIfPresent([Pair].self, forKey: .steps) ?? []
        book = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .book))
        let rawWaiting = try c.decodeIfPresent([String: JSONValue].self, forKey: .waiting) ?? [:]
        waiting = Copy.texts(rawWaiting)
        tips = rawWaiting["tips"]?.arrayValue?.compactMap(\.stringValue) ?? []
        visit = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .visit))
        host = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .host))
        pay = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .pay))
        shop = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .shop))
        observer = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .observer))
        plan = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .plan))
        demo = Copy.texts(try c.decodeIfPresent([String: JSONValue].self, forKey: .demo))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(cta, forKey: .cta)
        try c.encode(steps, forKey: .steps)
        try c.encode(book, forKey: .book)
        var w = waiting.mapValues { JSONValue.string($0) }
        if !tips.isEmpty { w["tips"] = .array(tips.map { .string($0) }) }
        try c.encode(w, forKey: .waiting)
        try c.encode(visit, forKey: .visit)
        try c.encode(host, forKey: .host)
        try c.encode(pay, forKey: .pay)
        try c.encode(shop, forKey: .shop)
        try c.encode(observer, forKey: .observer)
        try c.encode(plan, forKey: .plan)
        try c.encode(demo, forKey: .demo)
    }

    private static func texts(_ raw: [String: JSONValue]?) -> [String: String] {
        (raw ?? [:]).compactMapValues(\.stringValue)
    }
}

enum Flow: String, Codable, Hashable {
    case oneToOne = "one_to_one"
    case queue
    case group
    case webinar
}

struct SessionInfo: Codable, Hashable {
    var noun: String
    var nounPlural: String
    var durationMin: Int
    var capacity: Int
}

/// What a use case sells (contract 1.1 › Payments): a paid booking, or products.
struct PaymentInfo: Codable, Hashable {
    var mode: String // booking | products
    var price: Int?
    var currency: String?
    var label: String?
}

struct UseCase: Codable, Hashable {
    var key: String
    var name: String
    var shortName: String
    var summary: String
    var status: String?
    var plan: String?
    var flow: Flow
    var hostLabel: String
    var guestLabel: String
    var pages: [String]
    var admit: Bool
    var copy: Copy
    var session: SessionInfo
    var payment: PaymentInfo?
    var observer: Bool?
    var whiteLabel: Bool?
}

struct ConfigOption: Codable, Hashable {
    var key: String
    var kind: String // bool | int | enum
    var label: String
    var values: [String]?
    var min: Int?
    var max: Int?
}

struct ToolbarButton: Codable, Hashable {
    var value: String
    var label: String
}

struct Catalog: Codable {
    var version: String
    var themes: [Theme]
    var useCases: [String: UseCase]
    var conference: Conference

    struct Conference: Codable {
        var toolbar: [ToolbarButton]
        var configOptions: [ConfigOption]
    }
}

/// kit.config.json (written by the kit generator, edited by you).
struct KitConfig: Codable {
    var theme: String?
    var useCase: String?
    var appName: String?
    /// The kit server's address, for a phone (your computer's address and the web app's port).
    var apiUrl: String?
    /// The web stack's port (written by the kit generator), used when apiUrl is empty.
    var apiPort: Int?
    /// "My brand" kits: name, colours, logo and texts over the corporate theme.
    var brand: [String: JSONValue]?
}

struct Kit: Equatable {
    var theme: Theme
    var useCase: UseCase
    var appName: String
}

enum KitResolver {
    /// The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes.
    static func theme(_ catalog: Catalog, _ config: KitConfig) -> Theme {
        let key = config.theme.flatMap { $0.isEmpty ? nil : $0 } ?? "clinic"
        let fallback = catalog.themes.first { $0.key == "clinic" } ?? catalog.themes[0]
        if key == "my-brand", let brand = config.brand {
            let base = catalog.themes.first { $0.key == "corporate" } ?? catalog.themes[0]
            guard case .object(var merged)? = try? JSONValue.from(base) else { return base }
            for (k, v) in brand where k != "texts" { merged[k] = v }
            var texts = merged["texts"]?.objectValue ?? [:]
            for (k, v) in brand["texts"]?.objectValue ?? [:] where !v.isEmptyValue { texts[k] = v }
            merged["texts"] = .object(texts)
            merged["key"] = .string("my-brand")
            return (try? JSONValue.object(merged).decode(Theme.self)) ?? base
        }
        return catalog.themes.first { $0.key == key } ?? fallback
    }

    static func useCase(_ catalog: Catalog, _ config: KitConfig, _ theme: Theme) -> UseCase {
        let key = [config.useCase, theme.defaultUseCase].compactMap { $0 }.first { !$0.isEmpty } ?? "telehealth"
        return catalog.useCases[key] ?? catalog.useCases["telehealth"]!
    }

    static func appName(_ config: KitConfig, _ theme: Theme) -> String {
        if let name = config.appName, !name.isEmpty { return name }
        if config.theme == "my-brand", let name = config.brand?["name"]?.stringValue, !name.isEmpty { return name }
        return theme.name
    }

    static func kit(_ catalog: Catalog, _ config: KitConfig) -> Kit {
        let theme = theme(catalog, config)
        return Kit(theme: theme, useCase: useCase(catalog, config, theme), appName: appName(config, theme))
    }

    /// The kit as the kit server describes it (GET /api/kit/config: theme, useCase, appName), or nil when the answer
    /// is not a usable kit (an older or different server). The server's answer wins over the bundled copy.
    static func fromServer(theme: Theme?, useCase: UseCase?, appName: String?) -> Kit? {
        guard let theme, let useCase, !theme.key.isEmpty, !theme.colors.primary.isEmpty else { return nil }
        let name = [appName, theme.name].compactMap { $0 }.first { !$0.isEmpty } ?? "Meet Hour"
        return Kit(theme: theme, useCase: useCase, appName: name)
    }
}

/// The files bundled into the app at build time (kit/catalog.json and kit.config.json from the mobile folder).
enum Bundled {
    static func catalog(in bundle: Bundle = .main) -> Catalog {
        guard let url = bundle.url(forResource: "catalog", withExtension: "json", subdirectory: "kit")
            ?? bundle.url(forResource: "catalog", withExtension: "json"),
            let data = try? Data(contentsOf: url) else {
            fatalError("kit/catalog.json is not in the app. Run `node scripts/create-kit.mjs --in-place` (or generate a kit) and build again.")
        }
        do {
            return try JSONDecoder().decode(Catalog.self, from: data)
        } catch {
            fatalError("kit/catalog.json could not be read: \(error)")
        }
    }

    static func config(in bundle: Bundle = .main) -> KitConfig {
        guard let url = bundle.url(forResource: "kit.config", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let config = try? JSONDecoder().decode(KitConfig.self, from: data) else { return KitConfig() }
        return config
    }
}

// MARK: - Texts and helpers

/// The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
func vars(_ u: UseCase) -> [String: String] {
    ["noun": u.session.noun, "nounPlural": u.session.nounPlural, "host": u.hostLabel.lowercased(), "guest": u.guestLabel.lowercased()]
}

/// A fill() bound to a use case: f("Book a {noun}") → "Book a visit".
struct Filler {
    let base: [String: String]
    init(_ u: UseCase) { base = vars(u) }
    func callAsFunction(_ text: String?, _ extra: [String: String] = [:]) -> String {
        fillWith(text, base.merging(extra) { _, new in new })
    }
}

/// Where "Book" leads: the booking screen, or the host screen for kits without public booking.
func hasBooking(_ u: UseCase) -> Bool {
    u.flow == .queue || u.pages.contains("book")
}

/// The theme photo: served by the kit's web app (`<api>/themes/<key>.jpg`), or a full URL from a my-brand kit.
func photoUrl(_ theme: Theme, apiBase: String) -> String? {
    let photo = theme.photo
    if photo.isEmpty { return nil }
    if photo.range(of: "^https?://", options: .regularExpression) != nil { return photo }
    var base = apiBase
    while base.hasSuffix("/") { base.removeLast() }
    var path = photo
    while path.hasPrefix("/") { path.removeFirst() }
    return "\(base)/\(path)"
}
