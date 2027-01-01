// Meeting settings helpers for the host screens: the toolbar groups of Dashboard › Conference UI Settings.
// Groups as on the Conference UI Settings page (web/app/host/MeetingSettings.tsx).
import Foundation

let toolbarGroups: [(name: String, values: [String])] = [
    ("Audio and video", ["microphone", "camera", "fodeviceselection", "noise-suppression", "select-background", "videoquality", "volume-control", "closeaudio", "hideselfview"]),
    ("Sharing", ["desktop", "shareaudio", "sharedvideo", "office_share", "whiteboard", "livepad"]),
    ("Taking part", ["chat", "raisehand", "reactions", "polls", "closedcaptions", "voicecommand", "feedback"]),
    ("Hosting", ["participants-pane", "mute-everyone", "breakout-rooms", "recording", "localrecording", "livestreaming", "invite", "stats", "adddonorbox", "addclickNpledge"]),
    ("Layout", ["tileview", "filmstrip", "horizontalstrip", "stageview", "layouts", "fullscreen", "zoomin", "zoomout", "fit-video", "pin-user", "moderator-pin", "fixed-floating", "participant-count"]),
    ("More", ["settings", "profile", "shortcuts", "help", "embedmeeting", "download", "hangup"]),
]

struct ToolbarGroup: Equatable {
    let name: String
    let values: [String]
}

/// The toolbar buttons the server knows, in the web's groups, unknown ones under "Other".
func groupToolbar(_ known: [String]) -> [ToolbarGroup] {
    let set = Set(known)
    let placed = Set(toolbarGroups.flatMap(\.values))
    let rest = known.filter { !placed.contains($0) }
    return (toolbarGroups.map { ToolbarGroup(name: $0.name, values: $0.values.filter { set.contains($0) }) } + [ToolbarGroup(name: "Other", values: rest)])
        .filter { !$0.values.isEmpty }
}

/// Video quality values as the dashboard names them.
func resolutionLabel(_ v: String) -> String {
    v == "2160" ? "Ultra HD (2160p)" : v == "1080" ? "Full HD (1080p)" : "\(v)p"
}
