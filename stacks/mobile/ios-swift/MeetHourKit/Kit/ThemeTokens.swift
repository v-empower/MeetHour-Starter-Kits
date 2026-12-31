// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the React Native app (src/theme.ts), so the app and the web pages look alike. Screens read them from the
// environment (\.tokens, set in RootView for the system's light or dark mode).
import SwiftUI

typealias RGB = (Double, Double, Double)

enum Scheme: String { case light, dark }

func hexToRgb(_ hex: String) -> RGB {
    var h = hex.replacingOccurrences(of: "#", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
    if h.count == 3 { h = h.map { "\($0)\($0)" }.joined() }
    // Like JavaScript's parseInt(h.slice(0, 6), 16): the leading hex digits, nothing when there are none.
    let digits = String(h.prefix(6).prefix { $0.isHexDigit })
    guard !digits.isEmpty, let n = Int(digits, radix: 16) else { return (0, 0, 0) }
    return (Double((n >> 16) & 255), Double((n >> 8) & 255), Double(n & 255))
}

/// Math.round as JavaScript does it (halves go up).
private func jsRound(_ v: Double) -> Double { (v + 0.5).rounded(.down) }

func rgbToHex(_ rgb: RGB) -> String {
    "#" + [rgb.0, rgb.1, rgb.2].map { v in
        String(format: "%02x", Int(max(0, min(255, jsRound(v)))))
    }.joined()
}

/// Mix colour a with b; amount 0 = a, 1 = b.
func mix(_ a: String, _ b: String, _ amount: Double) -> String {
    let x = hexToRgb(a), y = hexToRgb(b)
    return rgbToHex((x.0 + (y.0 - x.0) * amount, x.1 + (y.1 - x.1) * amount, x.2 + (y.2 - x.2) * amount))
}

/// WCAG relative luminance.
func luminance(_ hex: String) -> Double {
    let (r, g, b) = hexToRgb(hex)
    let c = [r, g, b].map { v -> Double in
        let s = v / 255
        return s <= 0.03928 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

func contrast(_ a: String, _ b: String) -> Double {
    let l = [luminance(a), luminance(b)].sorted(by: >)
    return (l[0] + 0.05) / (l[1] + 0.05)
}

/// Darken (towards black) until text on the colour reaches the contrast ratio.
func readableOn(_ color: String, _ text: String, _ ratio: Double = 4.5) -> String {
    var c = color
    var i = 0
    while i < 20 && contrast(c, text) < ratio {
        c = mix(c, "#000000", 0.08)
        i += 1
    }
    return c
}

/// Lighten (towards white) until the colour reaches the contrast ratio on a dark background.
func liftOn(_ color: String, _ background: String, _ ratio: Double = 4.5) -> String {
    var c = color
    var i = 0
    while i < 20 && contrast(c, background) < ratio {
        c = mix(c, "#ffffff", 0.1)
        i += 1
    }
    return c
}

/// The web kit's CSS variables (--primary, --on-primary ...), camelCased, plus what it writes inline with color-mix():
/// soft tints, the hero kicker, alert and badge colours.
struct Tokens: Equatable {
    var primary, primaryHover, onPrimary, accent, brandDark, link: String
    var bg, surface, card, text, muted, border: String
    var bandBg, bandText, bandMuted: String
    var primarySoft, kicker: String
    var danger, dangerSurface, dangerText: String
    var waitBg, waitText, waitBorder: String
    var liveBg, liveText, liveBorder: String

    /// Every token by its React Native name, for comparing with the React Native app's own tokens().
    var all: [String: String] {
        ["primary": primary, "primaryHover": primaryHover, "onPrimary": onPrimary, "accent": accent, "brandDark": brandDark,
         "link": link, "bg": bg, "surface": surface, "card": card, "text": text, "muted": muted, "border": border,
         "bandBg": bandBg, "bandText": bandText, "bandMuted": bandMuted, "primarySoft": primarySoft, "kicker": kicker,
         "danger": danger, "dangerSurface": dangerSurface, "dangerText": dangerText, "waitBg": waitBg, "waitText": waitText,
         "waitBorder": waitBorder, "liveBg": liveBg, "liveText": liveText, "liveBorder": liveBorder]
    }
}

func tokens(_ colors: ThemeColors) -> (light: Tokens, dark: Tokens) {
    let onPrimary = "#ffffff"
    let button = readableOn(colors.primary, onPrimary, 4.5)
    let danger = "#dc2626"
    let light = Tokens(
        primary: button,
        primaryHover: readableOn(colors.primary_hover, onPrimary, 4.5),
        onPrimary: onPrimary,
        accent: colors.accent,
        brandDark: colors.dark,
        link: readableOn(colors.primary, "#ffffff", 4.5),
        bg: "#ffffff",
        surface: mix(colors.primary, "#ffffff", 0.94),
        card: "#ffffff",
        text: "#0f172a",
        muted: "#475569",
        border: mix(colors.primary, "#e2e8f0", 0.8),
        bandBg: readableOn(colors.dark, "#ffffff", 7),
        bandText: "#ffffff",
        bandMuted: mix(colors.primary, "#ffffff", 0.82),
        primarySoft: mix("#ffffff", button, 0.12),
        kicker: mix("#ffffff", colors.accent, 0.7),
        danger: danger,
        dangerSurface: mix("#ffffff", danger, 0.1),
        dangerText: "#991b1b",
        waitBg: "#fef3c7", waitText: "#78350f", waitBorder: "#fcd34d",
        liveBg: "#dcfce7", liveText: "#14532d", liveBorder: "#86efac"
    )
    let darkBg = mix(colors.dark, "#000000", 0.55)
    let darkCard = mix(darkBg, "#ffffff", 0.08)
    var dark = light
    // Same as the web; liftOn only steps in for a palette whose light primary would be too dim on the dark card.
    dark.link = liftOn(mix(colors.primary, "#ffffff", 0.45), darkCard, 4.5)
    dark.bg = darkBg
    dark.surface = mix(darkBg, "#ffffff", 0.05)
    dark.card = darkCard
    dark.text = "#e5e7eb"
    dark.muted = "#a3adbb"
    dark.border = mix(darkBg, "#ffffff", 0.16)
    dark.bandBg = mix(darkBg, "#ffffff", 0.04)
    dark.bandMuted = "#cbd5e1"
    dark.primarySoft = mix(darkCard, button, 0.25)
    dark.dangerSurface = mix(darkCard, danger, 0.18)
    dark.dangerText = "#fecaca"
    return (light, dark)
}

/// The hero's fallback when the theme photo cannot load: the theme's dark colour into its primary.
func heroGradient(_ colors: ThemeColors) -> [String] {
    [readableOn(colors.dark, "#ffffff", 7), mix(colors.dark, colors.primary, 0.55), readableOn(colors.primary, "#ffffff", 4.5)]
}

// MARK: - SwiftUI

extension Color {
    init(hex: String, opacity: Double = 1) {
        let (r, g, b) = hexToRgb(hex)
        self.init(.sRGB, red: r / 255, green: g / 255, blue: b / 255, opacity: opacity)
    }
}

/// The current scheme's tokens as SwiftUI colours: `t.primary`, `t.text` ...
@dynamicMemberLookup
struct Palette: Equatable {
    let tokens: Tokens
    subscript(dynamicMember key: KeyPath<Tokens, String>) -> Color { Color(hex: tokens[keyPath: key]) }
}

private struct PaletteKey: EnvironmentKey {
    static let defaultValue = Palette(tokens: tokens(ThemeColors(primary: "#0f766e", primary_hover: "#0d9488", dark: "#042f2e", accent: "#fb923c")).light)
}

extension EnvironmentValues {
    var t: Palette {
        get { self[PaletteKey.self] }
        set { self[PaletteKey.self] = newValue }
    }
}
