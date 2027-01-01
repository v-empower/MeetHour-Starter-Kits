package io.meethour.starterkit

import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.JoinConference
import io.meethour.starterkit.kit.KitJson
import io.meethour.starterkit.kit.TOOLBAR_GROUPS
import io.meethour.starterkit.kit.groupToolbar
import io.meethour.starterkit.kit.resolutionLabel
import io.meethour.starterkit.meeting.KNOWN_FLAGS
import io.meethour.starterkit.meeting.demoEndsAt
import io.meethour.starterkit.meeting.featureFlags
import io.meethour.starterkit.meeting.meetHourOptions
import io.meethour.starterkit.meeting.prejoinEnabled
import io.meethour.starterkit.meeting.serverUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class JoinTest {
    /** A join answer as the kit API sends it (contract/kit-api.md › Join). */
    private val answer = """{"domain":"meethour.io","meetingId":"MHR261230981","jwt":"eyJhbGciOi.test.sig","passcode":"k3Q9xT2mPa","apiKey":"a1b2",
        "displayName":"Jordan Reyes","role":"guest","demo":true,"expiresAt":"2026-12-30T10:10:00Z",
        "conference":{"toolbar":["microphone","camera","chat","closedcaptions","hangup"],"config":{"prejoinPageEnabled":true,"disableEmail":true},
        "featureFlags":{"invite.enabled":false,"recording.enabled":true,"live-streaming.enabled":false,
        "tile-view.enabled":false,"video-share.enabled":false,"toolbox.enabled":true,"prejoinpage.enabled":true,"welcomepage.enabled":false}},"joinUrl":"https://meethour.io/MHR261230981?pcode=k3Q9xT2mPa&mt=eyJ"}"""
    private val join: Join = KitJson.decodeFromString(Join.serializer(), answer)
    private fun with(conference: String?): Join = join.copy(conference = conference?.let { KitJson.decodeFromString(JoinConference.serializer(), it) })

    @Test
    fun mapsTheJoinAnswerOntoTheSdkOptions() {
        val o = meetHourOptions(join)
        assertEquals("MHR261230981", o.room)
        assertEquals("https://meethour.io", o.serverUrl)
        assertEquals("eyJhbGciOi.test.sig", o.token)
        assertEquals("k3Q9xT2mPa", o.pcode)
        assertEquals("Jordan Reyes", o.displayName)
        assertNull(o.email)
        assertTrue(o.prejoinPageEnabled)
        assertTrue(o.disableInviteFunctions)
        assertEquals(true, o.featureFlags["recording.enabled"])
        assertEquals(false, o.featureFlags["tile-view.enabled"])
        assertEquals(KNOWN_FLAGS.toSet(), o.featureFlags.keys)
    }

    @Test
    fun passesTheServerFeatureFlagsThroughBooleansOnlyAndKeepsTheWelcomePageOff() {
        val flags = featureFlags(with("""{"featureFlags":{"recording.enabled":"true","pip.enabled":true,"welcomepage.enabled":true,"bad key!":true,"odd.enabled":"maybe","num.enabled":0}}"""))
        assertEquals(true, flags["recording.enabled"])
        assertEquals(true, flags["pip.enabled"])
        assertEquals(false, flags["num.enabled"])
        assertEquals(false, flags["welcomepage.enabled"])
        assertNull(flags["bad key!"])
        assertNull(flags["odd.enabled"])
    }

    @Test
    fun neverSendsTheFlagsTheMobileMeetingIgnores() {
        val flags = featureFlags(with("""{"toolbar":["chat","raisehand","closedcaptions"],"featureFlags":{"chat.enabled":true,"raise-hand.enabled":true,"close-captions.enabled":true}}"""))
        for (k in listOf("chat.enabled", "raise-hand.enabled", "close-captions.enabled")) assertFalse(k, flags.containsKey(k))
    }

    @Test
    fun worksOutTheFlagsFromTheToolbarWhenAnOlderServerSendsNone() {
        val flags = featureFlags(with("""{"toolbar":["chat","raisehand","tileview","recording","invite"],"config":{}}"""))
        val expected = mapOf(
            "tile-view.enabled" to true, "recording.enabled" to true, "invite.enabled" to true, "live-streaming.enabled" to false,
            "video-share.enabled" to false, "toolbox.enabled" to true, "prejoinpage.enabled" to true, "welcomepage.enabled" to false,
        )
        for ((k, v) in expected) assertEquals(k, v, flags[k])
        assertEquals(KNOWN_FLAGS.toSet(), flags.keys)
        assertEquals(false, featureFlags(with("""{"toolbar":[]}"""))["toolbox.enabled"])
    }

    @Test
    fun turnsThePrejoinPageOffOnlyWhenTheConfigSettingsSaySo() {
        assertFalse(prejoinEnabled(with("""{"config":{"prejoinPageEnabled":false}}""")))
        assertFalse(prejoinEnabled(with("""{"config":{"prejoinPageEnabled":"false"}}""")))
        assertTrue(prejoinEnabled(with("""{"config":{}}""")))
        assertTrue(prejoinEnabled(with(null)))
        val o = meetHourOptions(with("""{"config":{"prejoinPageEnabled":false},"featureFlags":{"prejoinpage.enabled":true}}"""))
        assertFalse(o.prejoinPageEnabled)
        assertEquals(false, o.featureFlags["prejoinpage.enabled"])
    }

    @Test
    fun allowsInviteLinksOnlyWhenTheHostTurnedTheInviteButtonOn() {
        assertFalse(meetHourOptions(with("""{"featureFlags":{"invite.enabled":true}}""")).disableInviteFunctions)
        assertTrue(meetHourOptions(with("""{}""")).disableInviteFunctions)
    }

    @Test
    fun buildsTheServerUrlFromAnyFormOfDomain() {
        assertEquals("https://meethour.io", serverUrl("meethour.io"))
        assertEquals("https://meet.example.com", serverUrl("https://meet.example.com/"))
        assertEquals("https://meet.example.com", serverUrl(" meet.example.com "))
        assertThrows(IllegalArgumentException::class.java) { serverUrl("") }
    }

    @Test
    fun addsEmailAndSubjectOnlyWhenGivenAndHandlesAMissingPasscodeAndToken() {
        val bare = KitJson.decodeFromString(Join.serializer(), """{"meetingId":"KitTest1","jwt":"","passcode":"","domain":"meethour.io","displayName":"Sam"}""")
        val o = meetHourOptions(bare, email = "jordan@example.com", subject = "Video visit")
        assertEquals("", o.pcode)
        assertEquals("", o.token)
        assertEquals("jordan@example.com", o.email)
        assertEquals("Video visit", o.subject)
        assertNull(meetHourOptions(join).subject)
    }

    @Test
    fun knowsWhenADemoMeetingEnds() {
        assertEquals("2026-12-30T10:10:00Z", demoEndsAt(join).toString())
        assertNull(demoEndsAt(join.copy(demo = false)))
        assertNull(demoEndsAt(join.copy(expiresAt = "soon")))
    }

    @Test
    fun readsTheObserverJoin() {
        val observer = KitJson.decodeFromString(Join.serializer(), """{"meetingId":"M1","role":"observer","observerVisible":true}""")
        assertTrue(observer.observerVisible)
        assertFalse(join.observerVisible)
    }

    @Test
    fun placesEveryCatalogToolbarButtonInAGroupLikeTheWebDashboard() {
        val known = TestKit.catalog.conference.toolbar.map { it.value }
        val grouped = groupToolbar(known)
        assertEquals(known.sorted(), grouped.flatMap { it.second }.sorted())
        assertEquals(TOOLBAR_GROUPS.map { it.first }.filter { n -> grouped.any { it.first == n } }, grouped.map { it.first }.take(grouped.count { it.first != "Other" }))
    }

    @Test
    fun putsUnknownButtonsUnderOtherAndDropsEmptyGroups() {
        assertEquals(listOf("Taking part" to listOf("chat"), "Other" to listOf("brand-new-button")), groupToolbar(listOf("chat", "brand-new-button")))
        assertEquals("Full HD (1080p)", resolutionLabel("1080"))
        assertEquals("720p", resolutionLabel("720"))
    }
}
