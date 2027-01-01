import XCTest
@testable import MeetHourKit

final class FillTests: XCTestCase {
    func testFillsKnownWordsAndCapitalises() {
        XCTAssertEqual(fillWith("{host} dashboard", ["host": "clinician"]), "Clinician dashboard")
        XCTAssertEqual(fillWith("Book a video {noun}", ["noun": "visit"]), "Book a video visit")
        XCTAssertEqual(fillWith("{count} seats left", ["count": "3"]), "3 seats left")
    }

    func testLeavesUnknownWordsAndCopesWithNothing() {
        XCTAssertEqual(fillWith("Starts {time}", [:]), "Starts {time}")
        XCTAssertEqual(fillWith(nil, [:]), "")
        XCTAssertEqual(fillWith("", ["noun": "x"]), "")
    }

    func testFillsEveryTextOfEveryUseCase() {
        let catalog = Bundled.catalog()
        XCTAssertEqual(catalog.useCases.count, 18)
        for u in catalog.useCases.values {
            let f = Filler(u)
            let texts = [u.copy.cta] + u.copy.steps.flatMap { [$0.title, $0.text] } + Array(u.copy.book.values) + Array(u.copy.host.values)
                + Array(u.copy.visit.values) + Array(u.copy.waiting.values) + Array(u.copy.pay.values) + Array(u.copy.shop.values)
                + Array(u.copy.observer.values) + Array(u.copy.plan.values)
            for text in texts {
                let out = f(text, ["time": "Wed 30 Dec, 10:00", "title": "Yoga", "count": "2", "amount": "$25.00"])
                XCTAssertNil(out.range(of: "\\{(noun|nounPlural|host|guest|time|title|count|amount)\\}", options: .regularExpression), "\(u.key): \(out)")
            }
        }
    }

    func testUsesTheUseCaseNounsAndLabels() {
        let catalog = Bundled.catalog()
        let tele = catalog.useCases["telehealth"]!
        XCTAssertEqual(vars(tele), ["noun": "visit", "nounPlural": "visits", "host": "clinician", "guest": "patient"])
        let support = catalog.useCases["support"]!
        XCTAssertEqual(Filler(support)(support.copy.host["title"]), "\(support.hostLabel) queue")
        XCTAssertEqual(tele.copy.tips.count, 3)
    }

    func testListsWeekdaysOnlyAndPlainDays() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let friday = calendar.date(from: DateComponents(year: 2026, month: 12, day: 25, hour: 15))!
        XCTAssertEqual(nextWeekdays(3, from: friday, calendar: calendar).map { ymd($0, calendar: calendar) }, ["2026-12-25", "2026-12-28", "2026-12-29"])
        XCTAssertEqual(nextDays(3, from: friday, calendar: calendar).map { ymd($0, calendar: calendar) }, ["2026-12-25", "2026-12-26", "2026-12-27"])
    }

    func testFormatsTimesInTheKitTimeZone() {
        XCTAssertEqual(formatTime("2026-12-30T10:00:00Z", timeZone: "UTC"), "Wed 30 Dec, 10:00")
        XCTAssertEqual(formatTime("2026-12-30T10:00:00.000Z", timeZone: "UTC"), "Wed 30 Dec, 10:00")
        XCTAssertEqual(formatClock("2026-12-30T10:30:00Z", timeZone: "UTC", locale: Locale(identifier: "en_GB")), "10:30")
        XCTAssertEqual(formatTime("not a date", timeZone: "UTC"), "")
        XCTAssertNotEqual(formatTime("2026-12-30T10:00:00Z", timeZone: "Not/AZone"), "")
        XCTAssertEqual(isoString(parseISO("2026-12-30T10:00:00Z")!), "2026-12-30T10:00:00.000Z")
    }

    func testFormatsMoneyFromMinorUnits() {
        let us = Locale(identifier: "en_US")
        XCTAssertEqual(formatMoney(2500, currency: "USD", locale: us), "$25.00")
        XCTAssertEqual(formatMoney(4900, currency: "usd", locale: us), "$49.00")
        XCTAssertEqual(formatMoney(500, currency: "JPY", locale: us), "¥500")
        XCTAssertEqual(formatMoney(1200, currency: nil, locale: us), "$12.00")
    }
}

final class KitResolutionTests: XCTestCase {
    let catalog = Bundled.catalog()

    func testReadsThemeAndUseCaseFromKitConfig() {
        XCTAssertEqual(KitResolver.kit(catalog, KitConfig(theme: "clinic", useCase: "telehealth")).useCase.key, "telehealth")
        XCTAssertEqual(KitResolver.kit(catalog, KitConfig(theme: "yoga")).useCase.key, "paid-sessions")
        XCTAssertEqual(KitResolver.kit(catalog, KitConfig(theme: "nope")).theme.key, "clinic")
        XCTAssertEqual(KitResolver.kit(catalog, KitConfig(theme: "dental", appName: "Bright Smiles")).appName, "Bright Smiles")
        XCTAssertEqual(KitResolver.kit(catalog, KitConfig(theme: "clinic", useCase: "unknown")).useCase.key, "telehealth")
    }

    func testBuildsMyBrandKitsOnTheCorporateTheme() {
        let brand: [String: JSONValue] = [
            "name": .string("Acme Care"),
            "colors": .object(["primary": .string("#123456"), "primary_hover": .string("#234567"), "dark": .string("#012345"), "accent": .string("#ff9900")]),
            "texts": .object(["text1": .string("Care at home"), "title": .string("")]),
        ]
        let kit = KitResolver.kit(catalog, KitConfig(theme: "my-brand", brand: brand))
        let corporate = catalog.themes.first { $0.key == "corporate" }!
        XCTAssertEqual(kit.theme.key, "my-brand")
        XCTAssertEqual(kit.appName, "Acme Care")
        XCTAssertEqual(kit.theme.colors.primary, "#123456")
        XCTAssertEqual(kit.theme.texts.text1, "Care at home")
        XCTAssertEqual(kit.theme.texts.title, corporate.texts.title) // empty brand texts keep the base text
    }

    func testTakesTheKitFromTheServerWhenItAnswers() throws {
        let dental = catalog.themes.first { $0.key == "dental" }!
        let kit = KitResolver.fromServer(theme: dental, useCase: catalog.useCases["classroom"], appName: "Bright Smiles")
        XCTAssertEqual(kit?.theme.key, "dental")
        XCTAssertEqual(kit?.useCase.flow, .group)
        XCTAssertEqual(kit?.appName, "Bright Smiles")
        XCTAssertEqual(KitResolver.fromServer(theme: dental, useCase: catalog.useCases["classroom"], appName: nil)?.appName, dental.name)
        XCTAssertNil(KitResolver.fromServer(theme: nil, useCase: catalog.useCases["classroom"], appName: nil))
    }

    func testAServerAnswerThatIsNotAKitKeepsTheBundledOne() throws {
        let partial = Data(#"{"mode":"demo","theme":{"key":"x"},"useCase":{"key":"y"},"hostCodeHint":"demo"}"#.utf8)
        let config = try JSONDecoder().decode(ServerConfig.self, from: partial)
        XCTAssertNil(config.theme)
        XCTAssertNil(config.useCase)
        XCTAssertEqual(config.hostCodeHint, "demo")
        XCTAssertNil(config.payments)
    }

    func testFindsTheThemePhotoOnTheKitServer() {
        var clinic = catalog.themes.first { $0.key == "clinic" }!
        XCTAssertEqual(photoUrl(clinic, apiBase: "http://localhost:3000/"), "http://localhost:3000/themes/clinic.jpg")
        clinic.photo = "https://cdn.example.com/p.jpg"
        XCTAssertEqual(photoUrl(clinic, apiBase: "http://localhost:3000"), "https://cdn.example.com/p.jpg")
        clinic.photo = ""
        XCTAssertNil(photoUrl(clinic, apiBase: "http://localhost:3000"))
    }

    func testKnowsWhichKitsHavePublicBookingAndWhatTheySell() {
        XCTAssertTrue(hasBooking(catalog.useCases["telehealth"]!))
        XCTAssertTrue(hasBooking(catalog.useCases["support"]!))
        XCTAssertTrue(hasBooking(catalog.useCases["live-shopping"]!)) // viewers register before the show
        XCTAssertEqual(catalog.useCases["paid-sessions"]?.payment?.mode, "booking")
        XCTAssertEqual(catalog.useCases["paid-sessions"]?.payment?.price, 2500)
        XCTAssertEqual(catalog.useCases["live-shopping"]?.payment?.mode, "products")
        XCTAssertNil(catalog.useCases["telehealth"]?.payment)
        XCTAssertEqual(catalog.useCases["quality-review"]?.observer, true)
        XCTAssertEqual(catalog.useCases["white-label"]?.whiteLabel, true)
        XCTAssertEqual(catalog.useCases["webinar"]?.plan, "webinar")
    }

    func testOpensDeepLinks() {
        XCTAssertEqual(Route(url: URL(string: "meethourkit://book")!), .book)
        XCTAssertEqual(Route(url: URL(string: "meethourkit://waiting/b_1?t=tok")!), .waiting(id: "b_1", token: "tok"))
        XCTAssertEqual(Route(url: URL(string: "meethourkit://host/settings")!), .hostSettings)
        XCTAssertEqual(Route(url: URL(string: "meethourkit://host")!), .host)
        XCTAssertNil(Route(url: URL(string: "https://example.com/book")!))
    }
}

final class KeychainStoreTests: XCTestCase {
    func testKeepsTheHostCodeAndTheLastFiveBookings() {
        let store = KeychainStore(prefix: "io.meethour.starterkit.tests.\(UUID().uuidString)")
        store.setHostCode("demo")
        XCTAssertEqual(store.hostCode, "demo")
        store.clearHostCode()
        XCTAssertNil(store.hostCode)

        for i in 1...6 {
            store.saveBooking(SavedBooking(id: "b_\(i)", title: "Visit \(i)", startsAt: "2026-12-30T10:00:00Z", durationMin: 30), token: "tok\(i)")
        }
        XCTAssertEqual(store.listBookings().map(\.id), ["b_6", "b_5", "b_4", "b_3", "b_2"])
        XCTAssertEqual(store.bookingToken("b_6"), "tok6")
        XCTAssertNil(store.bookingToken("b_1"))
        store.forgetBooking("b_6")
        XCTAssertNil(store.bookingToken("b_6"))
        XCTAssertEqual(store.listBookings().first?.id, "b_5")
        for b in store.listBookings() { store.forgetBooking(b.id) }
        store.remove("kit.bookings")
    }
}
