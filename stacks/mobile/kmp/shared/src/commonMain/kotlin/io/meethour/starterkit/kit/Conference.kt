// Meeting settings helpers shared by the host screens: the toolbar groups of Dashboard › Conference UI Settings, in the
// same groups as the web dashboard's Meeting settings tab (web/app/host/MeetingSettings.tsx).
package io.meethour.starterkit.kit

val TOOLBAR_GROUPS: List<Pair<String, List<String>>> = listOf(
    "Audio and video" to listOf("microphone", "camera", "fodeviceselection", "noise-suppression", "select-background", "videoquality", "volume-control", "closeaudio", "hideselfview"),
    "Sharing" to listOf("desktop", "shareaudio", "sharedvideo", "office_share", "whiteboard", "livepad"),
    "Taking part" to listOf("chat", "raisehand", "reactions", "polls", "closedcaptions", "voicecommand", "feedback"),
    "Hosting" to listOf("participants-pane", "mute-everyone", "breakout-rooms", "recording", "localrecording", "livestreaming", "invite", "stats", "adddonorbox", "addclickNpledge"),
    "Layout" to listOf("tileview", "filmstrip", "horizontalstrip", "stageview", "layouts", "fullscreen", "zoomin", "zoomout", "fit-video", "pin-user", "moderator-pin", "fixed-floating", "participant-count"),
    "More" to listOf("settings", "profile", "shortcuts", "help", "embedmeeting", "download", "hangup"),
)

/** The toolbar buttons the server knows, in the web's groups, unknown ones under "Other"; empty groups dropped. */
fun groupToolbar(known: List<String>): List<Pair<String, List<String>>> {
    val set = known.toSet()
    val placed = TOOLBAR_GROUPS.flatMap { it.second }.toSet()
    val rest = known.filter { it !in placed }
    return (TOOLBAR_GROUPS.map { (name, values) -> name to values.filter { it in set } } + ("Other" to rest))
        .filter { it.second.isNotEmpty() }
}

/** Video quality values as the dashboard names them. */
fun resolutionLabel(v: String): String = when (v) {
    "2160" -> "Ultra HD (2160p)"
    "1080" -> "Full HD (1080p)"
    else -> "${v}p"
}
