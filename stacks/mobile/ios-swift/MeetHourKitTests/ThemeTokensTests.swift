import XCTest
@testable import MeetHourKit

/// Fixtures/rn-theme-tokens.json was made by running the React Native app's own tokens() and heroGradient()
/// (stacks/mobile/react-native/src/theme.ts) on the 22 catalog palettes and a few odd brand colours.
final class ThemeTokensTests: XCTestCase {
    private struct Fixture: Decodable {
        struct Entry: Decodable {
            let colors: ThemeColors
            let light: [String: String]
            let dark: [String: String]
            let heroGradient: [String]
        }
        let themes: [String: Entry]
        let helpers: [String: JSONValue]
    }

    private func fixture() throws -> Fixture {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "rn-theme-tokens", withExtension: "json"))
        return try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    }

    func testSameTokensAsTheReactNativeApp() throws {
        let f = try fixture()
        XCTAssertEqual(f.themes.count, 25)
        for (key, entry) in f.themes {
            let t = tokens(entry.colors)
            XCTAssertEqual(t.light.all, entry.light, "\(key) light")
            XCTAssertEqual(t.dark.all, entry.dark, "\(key) dark")
            XCTAssertEqual(heroGradient(entry.colors), entry.heroGradient, "\(key) hero gradient")
        }
    }

    func testColourMathsLikeTheReactNativeApp() throws {
        let h = try fixture().helpers
        XCTAssertEqual(readableOn("#ffff00", "#ffffff", 4.5), h["readableOn_yellow"]?.stringValue)
        XCTAssertEqual(liftOn("#1e3a8a", "#0b1020", 4.5), h["liftOn_navy"]?.stringValue)
        XCTAssertEqual(mix("#000000", "#ffffff", 0.5), h["mix_half"]?.stringValue)
        XCTAssertEqual(mix("#0f766e", "#ffffff", 0.94), h["mix_teal"]?.stringValue)
        XCTAssertEqual(contrast("#000000", "#ffffff"), try XCTUnwrap(h["contrast_black_white"]?.numberValue), accuracy: 1e-9)
        XCTAssertEqual(contrast("#0f766e", "#ffffff"), try XCTUnwrap(h["contrast_teal_white"]?.numberValue), accuracy: 1e-9)
        XCTAssertEqual(luminance("#0f766e"), try XCTUnwrap(h["luminance_teal"]?.numberValue), accuracy: 1e-12)
        XCTAssertEqual(rgbToHex((300, -4, 127.6)), h["rgbToHex_clamp"]?.stringValue)
        let partial = hexToRgb("#12zz56")
        XCTAssertEqual([partial.0, partial.1, partial.2], [0, 0, 18])
    }

    func testReadsAndWritesHex() {
        let teal = hexToRgb("#0f766e")
        XCTAssertEqual([teal.0, teal.1, teal.2], [15, 118, 110])
        let white = hexToRgb("#fff")
        XCTAssertEqual([white.0, white.1, white.2], [255, 255, 255])
        let bad = hexToRgb("nope")
        XCTAssertEqual([bad.0, bad.1, bad.2], [0, 0, 0])
        XCTAssertEqual(rgbToHex((15, 118, 110)), "#0f766e")
    }

    func testEveryThemeKeepsTextReadableInLightAndDark() {
        let catalog = Bundled.catalog()
        XCTAssertEqual(catalog.themes.count, 22)
        let pairs: [(String, KeyPath<Tokens, String>, KeyPath<Tokens, String>, Double)] = [
            ("button text", \.onPrimary, \.primary, 4.5),
            ("button text (pressed)", \.onPrimary, \.primaryHover, 4.5),
            ("body text", \.text, \.bg, 7),
            ("body text on cards", \.text, \.card, 7),
            ("muted text", \.muted, \.bg, 4.5),
            ("muted text on cards", \.muted, \.card, 4.5),
            ("muted text on the surface band", \.muted, \.surface, 4.5),
            ("links", \.link, \.card, 4.5),
            ("links on soft tints (icons)", \.link, \.primarySoft, 3),
            ("band text", \.bandText, \.bandBg, 4.5),
            ("band muted text", \.bandMuted, \.bandBg, 4.5),
            ("error text", \.dangerText, \.dangerSurface, 4.5),
            ("waiting badge", \.waitText, \.waitBg, 4.5),
            ("live badge", \.liveText, \.liveBg, 4.5),
        ]
        for theme in catalog.themes {
            let both = tokens(theme.colors)
            for (scheme, t) in [("light", both.light), ("dark", both.dark)] {
                for (what, fg, bg, ratio) in pairs {
                    let value = contrast(t[keyPath: fg], t[keyPath: bg])
                    XCTAssertGreaterThanOrEqual(value, ratio, "\(theme.key) \(scheme): \(what) \(t[keyPath: fg]) on \(t[keyPath: bg])")
                }
            }
            XCTAssertEqual(both.light.bg, "#ffffff")
            XCTAssertLessThan(contrast(both.dark.bg, "#000000"), 2.5)
            XCTAssertEqual(both.dark.primary, both.light.primary)
            let hero = heroGradient(theme.colors)
            XCTAssertGreaterThanOrEqual(contrast("#ffffff", hero[0]), 7)
            XCTAssertGreaterThanOrEqual(contrast("#ffffff", hero[2]), 4.5)
        }
    }
}
