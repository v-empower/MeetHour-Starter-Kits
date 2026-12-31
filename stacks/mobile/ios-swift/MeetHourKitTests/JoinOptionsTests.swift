import XCTest
@testable import MeetHourKit

final class JoinOptionsTests: XCTestCase {
    private func join(conference: Join.Conference? = Join.Conference(
        toolbar: ["microphone", "camera", "chat", "closedcaptions", "hangup"],
        config: ["prejoinPageEnabled": .bool(true), "disableEmail": .bool(true)],
        featureFlags: [
            "invite.enabled": .bool(false), "recording.enabled": .bool(true), "live-streaming.enabled": .bool(false),
            "tile-view.enabled": .bool(true), "video-share.enabled": .bool(false), "toolbox.enabled": .bool(true),
            "prejoinpage.enabled": .bool(true), "welcomepage.enabled": .bool(false),
        ]), passcode: String? = "k3Q9xT2mPa", demo: Bool = true, expiresAt: String? = "2026-12-30T10:10:00Z") -> Join {
        Join(domain: "meethour.io", meetingId: "MHR261230981", jwt: "eyJhbGciOi.test.sig", passcode: passcode, apiKey: "a1b2",
             displayName: "Jordan Reyes", role: "guest", demo: demo, observerVisible: nil, expiresAt: expiresAt, scriptUrl: nil, apiBase: nil,
             joinUrl: nil, conference: conference)
    }

    func testMapsTheJoinAnswerOntoConferenceOptions() {
        let o = meetHourOptions(join())
        XCTAssertEqual(o.room, "MHR261230981")
        XCTAssertEqual(o.serverURL.absoluteString, "https://meethour.io")
        XCTAssertEqual(o.token, "eyJhbGciOi.test.sig")
        XCTAssertEqual(o.pcode, "k3Q9xT2mPa")
        XCTAssertEqual(o.displayName, "Jordan Reyes")
        XCTAssertNil(o.email)
        XCTAssertTrue(o.prejoinPageEnabled)
        XCTAssertTrue(o.disableInviteFunctions)
        XCTAssertEqual(o.featureFlags["recording.enabled"], true)
        XCTAssertEqual(o.featureFlags["tile-view.enabled"], true)
        XCTAssertEqual(o.featureFlags["live-streaming.enabled"], false)
        XCTAssertEqual(Set(o.featureFlags.keys), Set(knownFlags))
    }

    func testSendsOnlyTheFlagsTheSdkActsOnAndKeepsTheWelcomePageOff() {
        let flags = featureFlags(Join.Conference(toolbar: nil, config: nil, featureFlags: [
            "recording.enabled": .string("true"), "tile-view.enabled": .number(0), "welcomepage.enabled": .bool(true),
            "chat.enabled": .bool(true), "raise-hand.enabled": .bool(true), "close-captions.enabled": .bool(true),
            "pip.enabled": .bool(true), "video-share.enabled": .string("maybe"),
        ]))
        XCTAssertEqual(flags["recording.enabled"], true)
        XCTAssertEqual(flags["tile-view.enabled"], false)
        XCTAssertEqual(flags["welcomepage.enabled"], false)
        // The mobile meeting ignores these, so they are never sent.
        for ignored in ["chat.enabled", "raise-hand.enabled", "close-captions.enabled", "pip.enabled"] { XCTAssertNil(flags[ignored], ignored) }
        XCTAssertNil(flags["video-share.enabled"])
    }

    func testWorksOutFlagsFromTheToolbarWhenAnOlderServerSendsNone() {
        let flags = featureFlags(Join.Conference(toolbar: ["chat", "raisehand", "tileview", "recording", "invite"], config: [:], featureFlags: nil))
        let expected: [String: Bool] = [
            "tile-view.enabled": true, "recording.enabled": true, "invite.enabled": true, "live-streaming.enabled": false,
            "video-share.enabled": false, "toolbox.enabled": true, "prejoinpage.enabled": true, "welcomepage.enabled": false,
        ]
        XCTAssertEqual(flags, expected)
        XCTAssertEqual(Set(flags.keys), Set(knownFlags))
        XCTAssertEqual(featureFlags(Join.Conference(toolbar: [], config: nil, featureFlags: nil))["toolbox.enabled"], false)
    }

    func testTurnsThePrejoinPageOffOnlyWhenConfigSettingsSaySo() {
        XCTAssertFalse(prejoinEnabled(Join.Conference(toolbar: nil, config: ["prejoinPageEnabled": .bool(false)], featureFlags: nil)))
        XCTAssertFalse(prejoinEnabled(Join.Conference(toolbar: nil, config: ["prejoinPageEnabled": .string("false")], featureFlags: nil)))
        XCTAssertTrue(prejoinEnabled(Join.Conference(toolbar: nil, config: [:], featureFlags: nil)))
        XCTAssertTrue(prejoinEnabled(nil))
        let o = meetHourOptions(join(conference: Join.Conference(toolbar: nil, config: ["prejoinPageEnabled": .bool(false)], featureFlags: ["prejoinpage.enabled": .bool(true)])))
        XCTAssertFalse(o.prejoinPageEnabled)
        XCTAssertEqual(o.featureFlags["prejoinpage.enabled"], false)
    }

    func testAllowsInviteLinksOnlyWhenTheHostTurnedThemOn() {
        XCTAssertFalse(meetHourOptions(join(conference: Join.Conference(toolbar: nil, config: nil, featureFlags: ["invite.enabled": .bool(true)]))).disableInviteFunctions)
        XCTAssertTrue(meetHourOptions(join(conference: Join.Conference(toolbar: nil, config: nil, featureFlags: nil))).disableInviteFunctions)
    }

    func testBuildsTheServerUrlFromAnyFormOfDomain() {
        XCTAssertEqual(serverUrl("meethour.io").absoluteString, "https://meethour.io")
        XCTAssertEqual(serverUrl("https://meet.example.com/").absoluteString, "https://meet.example.com")
        XCTAssertEqual(serverUrl("").absoluteString, "https://meethour.io")
    }

    func testAddsEmailAndSubjectOnlyWhenGivenAndHandlesAMissingPasscodeOrToken() {
        let o = meetHourOptions(join(passcode: nil), email: "jordan@example.com", subject: "Video visit")
        XCTAssertEqual(o.pcode, "")
        XCTAssertEqual(o.email, "jordan@example.com")
        XCTAssertEqual(o.subject, "Video visit")
        XCTAssertNil(meetHourOptions(join()).subject)
        // The demo token stand-in answers an empty jwt and passcode: the meeting opens as an open test room.
        var open = join(passcode: "")
        open.jwt = ""
        XCTAssertEqual(meetHourOptions(open).token, "")
    }

    func testKnowsWhenADemoMeetingEnds() {
        XCTAssertEqual(demoEndsAt(join()).map(isoString), "2026-12-30T10:10:00.000Z")
        XCTAssertNil(demoEndsAt(join(demo: false)))
        XCTAssertNil(demoEndsAt(join(expiresAt: "soon")))
    }

    func testReadsAJoinAnswerWithItsConference() throws {
        let json = #"{"join":{"domain":"meethour.io","meetingId":"M1","jwt":"j","passcode":"p","apiKey":"","displayName":"Quality lead (observer)","role":"observer","demo":true,"observerVisible":true,"expiresAt":"2026-12-30T10:10:00Z","conference":{"toolbar":["tileview","hangup"],"config":{"prejoinPageEnabled":true,"startAudioMuted":2,"customResolution":"720"},"featureFlags":{"tile-view.enabled":false,"chat.enabled":false}},"joinUrl":"https://meethour.io/M1?pcode=p&mt=j"}}"#
        let answer = try JSONDecoder().decode(JoinAnswer.self, from: Data(json.utf8))
        XCTAssertEqual(answer.join.role, "observer")
        XCTAssertEqual(answer.join.observerVisible, true)
        XCTAssertEqual(answer.join.conference?.config?["startAudioMuted"], .number(2))
        XCTAssertEqual(meetHourOptions(answer.join).featureFlags["tile-view.enabled"], false)
        XCTAssertNil(meetHourOptions(answer.join).featureFlags["chat.enabled"])
    }
}

final class ConferenceGroupsTests: XCTestCase {
    func testPlacesEveryCatalogToolbarButtonInAGroup() {
        let known = Bundled.catalog().conference.toolbar.map(\.value)
        let grouped = groupToolbar(known)
        XCTAssertEqual(grouped.flatMap(\.values).sorted(), known.sorted())
        XCTAssertEqual(grouped.map(\.name).filter { $0 != "Other" }, toolbarGroups.map(\.name).filter { n in grouped.contains { $0.name == n } })
    }

    func testPutsUnknownButtonsUnderOtherAndDropsEmptyGroups() {
        XCTAssertEqual(groupToolbar(["chat", "brand-new-button"]), [ToolbarGroup(name: "Taking part", values: ["chat"]), ToolbarGroup(name: "Other", values: ["brand-new-button"])])
    }

    func testNamesVideoQualityLikeTheDashboard() {
        XCTAssertEqual(resolutionLabel("2160"), "Ultra HD (2160p)")
        XCTAssertEqual(resolutionLabel("1080"), "Full HD (1080p)")
        XCTAssertEqual(resolutionLabel("720"), "720p")
    }
}

final class FeatherIconTests: XCTestCase {
    func testDrawsEveryIconInsideItsGrid() {
        let icons = FeatherIcons(bundle: Bundle(for: KitState.self))
        XCTAssertGreaterThan(icons.names.count, 280)
        for name in icons.names {
            let box = icons.path(name).boundingRect
            XCTAssertFalse(box.isEmpty && box.width == 0 && box.height == 0, name)
            XCTAssertTrue(CGRect(x: -0.5, y: -0.5, width: 25, height: 25).contains(box), "\(name) \(box)")
        }
        let catalog = Bundled.catalog()
        for theme in catalog.themes {
            for icon in [theme.icon] + theme.featureIcons + theme.videoFeatureIcons {
                XCTAssertTrue(icons.has(icon), "\(theme.key) uses \(icon)")
            }
        }
    }

    func testReadsArcsAndRelativeCommands() {
        // A circle drawn as two arcs, and a relative line.
        let circle = SVGPathParser.path("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z").boundingRect
        XCTAssertEqual(circle.minX, 2, accuracy: 0.01)
        XCTAssertEqual(circle.maxX, 22, accuracy: 0.01)
        XCTAssertEqual(circle.minY, 2, accuracy: 0.05)
        XCTAssertEqual(circle.maxY, 22, accuracy: 0.05)
        let line = SVGPathParser.path("M4 4l6 2h2v3").boundingRect
        XCTAssertEqual(line, CGRect(x: 4, y: 4, width: 8, height: 5))
    }
}
