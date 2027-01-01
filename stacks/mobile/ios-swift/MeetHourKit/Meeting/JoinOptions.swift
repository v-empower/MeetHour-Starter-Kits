// From the kit API's `join` answer to the Meet Hour iOS SDK's conference options (MeetHourConferenceOptions). The kit
// server decides how the meeting looks and behaves (Meeting settings on the host dashboard); the app passes its feature
// flags and pre-join choice straight to the SDK. Plain values here, so they can be tested without the SDK.
import Foundation

/// What MeetingView hands to MeetHourConferenceOptions.fromBuilder.
struct MeetHourOptions: Equatable {
    var room: String
    var serverURL: URL
    var token: String
    var pcode: String
    var displayName: String
    var email: String?
    var subject: String?
    var prejoinPageEnabled: Bool
    var disableInviteFunctions: Bool
    var featureFlags: [String: Bool]
}

/// The feature flags the Meet Hour mobile SDK acts on (contract/kit-api.md › Meeting look and behaviour). The meeting's
/// toolbar itself comes from the token (ui_config.TOOLBAR_BUTTONS with applyMeetingSettings); chat, raise hand and
/// captions flags are ignored by the mobile meeting, so they are not sent.
let knownFlags = [
    "recording.enabled", "live-streaming.enabled", "tile-view.enabled", "invite.enabled", "video-share.enabled",
    "toolbox.enabled", "prejoinpage.enabled", "welcomepage.enabled",
]

// Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
private let fromToolbar: [(flag: String, button: String)] = [
    ("invite.enabled", "invite"),
    ("recording.enabled", "recording"),
    ("live-streaming.enabled", "livestreaming"),
    ("tile-view.enabled", "tileview"),
    ("video-share.enabled", "sharedvideo"),
]

/// true / false from a JSON value the way the kit treats it: booleans, "true" / "false", 1 / 0.
func asBool(_ v: JSONValue?) -> Bool? {
    switch v {
    case .bool(let b)?: return b
    case .string("true")?: return true
    case .string("false")?: return false
    case .number(1)?: return true
    case .number(0)?: return false
    default: return nil
    }
}

/// Pre-join page: on unless the kit's Config Settings turn it off.
func prejoinEnabled(_ conference: Join.Conference?) -> Bool {
    asBool(conference?.config?["prejoinPageEnabled"]) != false
}

/// The SDK feature flags: the server's `conference.featureFlags` (booleans, the flags the SDK acts on only), filled in
/// from the toolbar when an older kit server sends none. The welcome page is always off (the app is the welcome page)
/// and the pre-join flag always matches prejoinPageEnabled.
func featureFlags(_ conference: Join.Conference?) -> [String: Bool] {
    var out: [String: Bool] = [:]
    for (key, value) in conference?.featureFlags ?? [:] where knownFlags.contains(key) {
        if let b = asBool(value) { out[key] = b }
    }
    if let toolbar = conference?.toolbar {
        for (flag, button) in fromToolbar where out[flag] == nil { out[flag] = toolbar.contains(button) }
        if out["toolbox.enabled"] == nil { out["toolbox.enabled"] = !toolbar.isEmpty }
    }
    out["prejoinpage.enabled"] = prejoinEnabled(conference)
    out["welcomepage.enabled"] = false
    return out
}

/// https://<domain>, whatever form the domain comes in ("meethour.io", "https://meethour.io/").
func serverUrl(_ domain: String) -> URL {
    var host = domain.trimmingCharacters(in: .whitespacesAndNewlines)
    if host.isEmpty { host = "meethour.io" }
    host = host.replacingOccurrences(of: "^https?://", with: "", options: [.regularExpression, .caseInsensitive])
    while host.hasSuffix("/") { host.removeLast() }
    return URL(string: "https://\(host)") ?? URL(string: "https://meethour.io")!
}

func meetHourOptions(_ join: Join, email: String? = nil, subject: String? = nil) -> MeetHourOptions {
    let flags = featureFlags(join.conference)
    return MeetHourOptions(
        room: join.meetingId,
        serverURL: serverUrl(join.domain),
        token: join.jwt,
        pcode: join.passcode ?? "",
        displayName: join.displayName,
        email: email?.isEmpty == false ? email : nil,
        subject: subject?.isEmpty == false ? subject : nil,
        prejoinPageEnabled: prejoinEnabled(join.conference),
        // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
        disableInviteFunctions: flags["invite.enabled"] != true,
        featureFlags: flags
    )
}

/// When a demo meeting ends ("10:42"), or nil for live meetings.
func demoEndsAt(_ join: Join) -> Date? {
    guard join.demo, let expires = join.expiresAt else { return nil }
    return parseISO(expires)
}
