// From the kit API's `join` answer to the Meet Hour SDK's conference options (Android: MeetHourConferenceOptions.Builder,
// iOS: MeetHourConferenceOptionsBuilder). The kit server decides how the meeting looks and behaves (Meeting settings on
// the host dashboard); the toolbar comes with the token (ui_config.TOOLBAR_BUTTONS with applyMeetingSettings), and the
// app passes only the feature flags the SDK acts on and the pre-join choice (contract/kit-api.md › Mobile rules).
package io.meethour.starterkit.meeting

import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.parseInstant
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlin.time.Instant

/** What the Meet Hour SDK is given for one join. */
data class MeetHourOptions(
    val room: String,
    val serverUrl: String,
    val token: String,
    val pcode: String,
    val displayName: String,
    val email: String? = null,
    val subject: String? = null,
    val prejoinPageEnabled: Boolean,
    val disableInviteFunctions: Boolean,
    val featureFlags: Map<String, Boolean>,
    /** The silent observer starts with microphone and camera off. */
    val audioMuted: Boolean? = null,
    val videoMuted: Boolean? = null,
)

/** The feature flags the kit API sends and the Meet Hour mobile SDKs act on. */
val KNOWN_FLAGS = listOf(
    "recording.enabled", "live-streaming.enabled", "tile-view.enabled", "invite.enabled", "video-share.enabled",
    "toolbox.enabled", "prejoinpage.enabled", "welcomepage.enabled",
)

/** Flags the mobile meeting ignores (the token's toolbar decides chat, raise hand and captions): never passed on. */
val IGNORED_FLAGS = setOf("chat.enabled", "raise-hand.enabled", "close-captions.enabled")

/** Off for the silent observer whatever the server sends: its buttons are the token's read-only (ghost) toolbar. */
val OBSERVER_OFF = listOf("invite.enabled", "recording.enabled", "live-streaming.enabled")

// Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
private val FROM_TOOLBAR = linkedMapOf(
    "invite.enabled" to "invite",
    "recording.enabled" to "recording",
    "live-streaming.enabled" to "livestreaming",
    "tile-view.enabled" to "tileview",
    "video-share.enabled" to "sharedvideo",
)

private val FLAG_KEY = Regex("^[a-z0-9.-]+$", RegexOption.IGNORE_CASE)

/** true / "true" / 1 and false / "false" / 0; anything else is not a boolean. */
fun asBool(v: JsonElement?): Boolean? {
    val p = v as? JsonPrimitive ?: return null
    if (p.isString) return when (p.content) { "true" -> true; "false" -> false; else -> null }
    p.booleanOrNull?.let { return it }
    return when (p.doubleOrNull) { 1.0 -> true; 0.0 -> false; else -> null }
}

/** Pre-join page: on unless the kit's Config Settings turn it off. */
fun prejoinEnabled(join: Join): Boolean = asBool(join.conference?.config?.get("prejoinPageEnabled")) != false

/**
 * The SDK feature flags: the server's `conference.featureFlags` (booleans only, without the flags the mobile meeting
 * ignores), filled in from the toolbar when an older kit server sends none. The welcome page is always off (the app is
 * the welcome page) and the pre-join flag always matches prejoinPageEnabled.
 */
fun featureFlags(join: Join): Map<String, Boolean> {
    val out = LinkedHashMap<String, Boolean>()
    join.conference?.featureFlags?.forEach { (key, value) ->
        val b = asBool(value)
        if (b != null && FLAG_KEY.matches(key) && key !in IGNORED_FLAGS) out[key] = b
    }
    val toolbar = join.conference?.toolbar
    if (toolbar != null) {
        for ((flag, button) in FROM_TOOLBAR) if (flag !in out) out[flag] = button in toolbar
        if ("toolbox.enabled" !in out) out["toolbox.enabled"] = toolbar.isNotEmpty()
    }
    out["prejoinpage.enabled"] = prejoinEnabled(join)
    out["welcomepage.enabled"] = false
    return out
}

/**
 * https://<domain> of the join answer, whatever form it comes in ("meethour.io", "https://meet.example.com/"). The
 * domain is always the kit server's (demo: the demo token answer's conference); the app has no default of its own.
 */
fun serverUrl(domain: String): String {
    val host = domain.trim().replace(Regex("^https?://", RegexOption.IGNORE_CASE), "").trimEnd('/')
    require(host.isNotEmpty()) { "The join answer has no meeting domain." }
    return "https://$host"
}

/**
 * The SDK options for a join. The silent observer (join.role "observer", or [observer]) gets the server's flags with
 * invite, recording and live streaming off, and starts with microphone and camera off.
 */
fun meetHourOptions(join: Join, email: String? = null, subject: String? = null, observer: Boolean = join.role == "observer"): MeetHourOptions {
    val flags = LinkedHashMap(featureFlags(join))
    if (observer) for (flag in OBSERVER_OFF) flags[flag] = false
    return MeetHourOptions(
        room = join.meetingId,
        serverUrl = serverUrl(join.domain),
        token = join.jwt,
        pcode = join.passcode,
        displayName = join.displayName,
        email = email?.takeIf { it.isNotEmpty() },
        subject = subject?.takeIf { it.isNotEmpty() },
        prejoinPageEnabled = prejoinEnabled(join),
        // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
        disableInviteFunctions = flags["invite.enabled"] != true,
        featureFlags = flags,
        audioMuted = if (observer) true else null,
        videoMuted = if (observer) true else null,
    )
}

/** When a demo meeting ends, or null for live meetings. */
fun demoEndsAt(join: Join): Instant? = if (!join.demo) null else parseInstant(join.expiresAt)
