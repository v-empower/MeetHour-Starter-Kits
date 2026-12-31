package io.meethour.starterkit

import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.JoinConference
import io.meethour.starterkit.kit.KitJson
import io.meethour.starterkit.meeting.IGNORED_FLAGS
import io.meethour.starterkit.meeting.KNOWN_FLAGS
import io.meethour.starterkit.meeting.OBSERVER_OFF
import io.meethour.starterkit.meeting.demoEndsAt
import io.meethour.starterkit.meeting.featureFlags
import io.meethour.starterkit.meeting.meetHourOptions
import io.meethour.starterkit.meeting.prejoinEnabled
import io.meethour.starterkit.meeting.serverUrl
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The join answer → Meet Hour SDK options: room, token, passcode, server, name, only the flags the SDK acts on. */
class JoinOptionsTest {
    private fun join(toolbar: List<String>? = null, config: JsonObject? = null, flags: JsonObject? = null, role: String = "guest") = Join(
        domain = "meethour.io", meetingId = "MHR261230981", jwt = "eyJ.a.b", passcode = "k3Q9xT2mPa", displayName = "Jordan Reyes",
        role = role, demo = true, expiresAt = "2026-12-30T10:10:00Z", conference = JoinConference(toolbar, config, flags),
    )

    @Test
    fun passesTheJoinAnswerToTheSdk() {
        val o = meetHourOptions(join(), email = "jordan@example.com")
        assertEquals("MHR261230981", o.room)
        assertEquals("https://meethour.io", o.serverUrl)
        assertEquals("eyJ.a.b", o.token)
        assertEquals("k3Q9xT2mPa", o.pcode)
        assertEquals("Jordan Reyes", o.displayName)
        assertEquals("jordan@example.com", o.email)
        assertTrue(o.prejoinPageEnabled)
        assertNull(o.audioMuted)
    }

    @Test
    fun takesTheServerFromTheJoinDomainWhateverItsForm() {
        assertEquals("https://meethour.io", serverUrl("meethour.io"))
        assertEquals("https://meet.example.com", serverUrl("https://meet.example.com/"))
        assertEquals("https://meet.example.com", serverUrl(" http://meet.example.com "))
        assertFailsWith<IllegalArgumentException> { serverUrl(" ") }
    }

    @Test
    fun sendsOnlyFlagsTheSdkActsOn() {
        val flags = featureFlags(join(flags = buildJsonObject {
            put("recording.enabled", true); put("chat.enabled", true); put("raise-hand.enabled", false); put("close-captions.enabled", true)
            put("invite.enabled", "false"); put("tile-view.enabled", 1); put("bad key!", true); put("toolbox.enabled", "maybe")
        }))
        for (f in IGNORED_FLAGS) assertFalse(f in flags, f)
        assertEquals(true, flags["recording.enabled"])
        assertEquals(false, flags["invite.enabled"])
        assertEquals(true, flags["tile-view.enabled"])
        assertFalse("bad key!" in flags)
        assertFalse("toolbox.enabled" in flags)
        assertEquals(false, flags["welcomepage.enabled"])
        assertEquals(true, flags["prejoinpage.enabled"])
        assertTrue(flags.keys.all { it in KNOWN_FLAGS })
    }

    @Test
    fun fillsFlagsFromTheToolbarForOlderServers() {
        val flags = featureFlags(join(toolbar = listOf("microphone", "camera", "invite", "tileview", "hangup")))
        assertEquals(true, flags["invite.enabled"])
        assertEquals(true, flags["tile-view.enabled"])
        assertEquals(false, flags["recording.enabled"])
        assertEquals(false, flags["live-streaming.enabled"])
        assertEquals(false, flags["video-share.enabled"])
        assertEquals(true, flags["toolbox.enabled"])
        assertEquals(false, featureFlags(join(toolbar = emptyList()))["toolbox.enabled"])
    }

    @Test
    fun followsThePrejoinPageSetting() {
        val off = join(config = buildJsonObject { put("prejoinPageEnabled", false) })
        assertFalse(prejoinEnabled(off))
        assertFalse(meetHourOptions(off).prejoinPageEnabled)
        assertEquals(false, featureFlags(off)["prejoinpage.enabled"])
        assertFalse(prejoinEnabled(join(config = buildJsonObject { put("prejoinPageEnabled", "false") })))
        assertTrue(prejoinEnabled(join(config = buildJsonObject { put("prejoinPageEnabled", JsonPrimitive("yes")) })))
    }

    @Test
    fun keepsInvitesOffUnlessTheHostTurnedThemOn() {
        assertTrue(meetHourOptions(join()).disableInviteFunctions)
        assertFalse(meetHourOptions(join(flags = buildJsonObject { put("invite.enabled", true) })).disableInviteFunctions)
    }

    @Test
    fun theSilentObserverJoinsMutedWithoutInviteRecordingOrStreaming() {
        val o = meetHourOptions(join(role = "observer", flags = buildJsonObject { put("invite.enabled", true); put("recording.enabled", true); put("live-streaming.enabled", true) }))
        for (f in OBSERVER_OFF) assertEquals(false, o.featureFlags[f], f)
        assertTrue(o.disableInviteFunctions)
        assertEquals(true, o.audioMuted)
        assertEquals(true, o.videoMuted)
    }

    @Test
    fun knowsWhenADemoMeetingEnds() {
        assertEquals("2026-12-30T10:10:00Z", demoEndsAt(join()).toString())
        assertNull(demoEndsAt(join().copy(demo = false)))
    }

    @Test
    fun readsTheJoinAnswerOfTheContract() {
        val j = KitJson.decodeFromString(Join.serializer(), """{"domain":"meethour.io","meetingId":"MHR1","jwt":"eyJ","passcode":"p","apiKey":"k","displayName":"J","role":"host","demo":true,"expiresAt":"2026-12-30T10:10:00Z","scriptUrl":"https://api.meethour.io/libs/v2.4.6/external_api.min.js","apiBase":"https://api.meethour.io","conference":{"toolbar":["chat"],"config":{},"featureFlags":{"invite.enabled":false}},"joinUrl":"https://meethour.io/MHR1?pcode=p&mt=eyJ"}""")
        assertEquals("host", j.role)
        assertEquals(false, featureFlags(j)["invite.enabled"])
        assertEquals("https://meethour.io/MHR1?pcode=p&mt=eyJ", j.joinUrl)
    }
}
