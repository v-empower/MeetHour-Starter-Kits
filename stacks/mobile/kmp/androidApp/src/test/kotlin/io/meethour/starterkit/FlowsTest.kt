package io.meethour.starterkit

import android.os.Looper
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.kit.observerCopy
import io.meethour.starterkit.kit.payCopy
import io.meethour.starterkit.kit.shopCopy
import io.meethour.starterkit.ui.KitApp
import io.meethour.starterkit.ui.KitModel
import io.meethour.starterkit.ui.Router
import io.meethour.starterkit.ui.Screen
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The kit API 1.1 flows on the real screens (Robolectric): a paid booking is paid (test payment) and then joins the
 * meeting with the join answer; live shopping buys a product; quality review observes silently; the host admits a
 * waiting guest; white-label kits carry no Meet Hour credit.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class FlowsTest {
    @get:Rule
    val compose = createComposeRule()

    private val server = FakeKitServer(TestKit.catalog)
    private val platform = FakePlatform()

    private fun settle(timeoutMs: Long = 30_000, condition: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            compose.waitForIdle()
            if (condition()) return true
            Thread.sleep(20)
        }
        return condition()
    }

    private fun shows(text: String) = compose.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(text: String) = assertTrue("not shown: $text", settle { shows(text) })

    private fun node(label: String): SemanticsNodeInteraction {
        assertTrue("no control: $label", settle { compose.onAllNodes(hasContentDescription(label)).fetchSemanticsNodes().isNotEmpty() })
        return compose.onAllNodes(hasContentDescription(label))[0]
    }

    private fun tap(label: String) = node(label).performScrollTo().performClick()

    private fun type(label: String, text: String) =
        compose.onAllNodes(hasContentDescription(label) and hasSetTextAction())[0].performScrollTo().performTextInput(text)

    private fun start(useCase: String, screen: Screen, signedIn: Boolean = false): KitModel {
        server.useCase = useCase
        val model = KitModel(platform, server.engine, bootDelayMs = 0)
        runBlocking { model.loadServer() }
        if (signedIn) runBlocking { model.signIn("demo") }
        compose.setContent { KitApp(model, Router(screen)) }
        return model
    }

    @Test
    fun paysABookingThenJoinsTheMeeting() {
        val model = start("paid-sessions", Screen.Waiting("b_1", "tok"))
        val u = model.state.kit.useCase
        val pay = "Pay ${formatMoney(u.payment!!.price, u.payment!!.currency)}"
        waitFor(payCopy(u).test)
        waitFor(payCopy(u).required)
        tap(pay)
        waitFor(payCopy(u).paid)
        assertTrue(server.calls.any { it.path == "/api/kit/bookings/b_1/pay" && it.headers["X-Booking-Token"] == "tok" })
        val join = io.meethour.starterkit.kit.makeFill(u)(u.copy.waiting.checkin, emptyMap())
        tap(join)
        assertTrue("the meeting did not open", settle { platform.meetings.launched.isNotEmpty() })
        val o = platform.meetings.launched.single()
        assertEquals("MHR261231001", o.room)
        assertEquals("https://meethour.io", o.serverUrl)
        assertEquals("eyJ.test.sig", o.token)
        assertEquals("k3Q9xT2mPa", o.pcode)
        assertEquals("Jordan Reyes", o.displayName)
        assertFalse("chat.enabled" in o.featureFlags)
        waitFor("Demo meeting")
    }

    @Test
    fun buysAProductInTheShop() {
        val model = start("live-shopping", Screen.Shop)
        val u = model.state.kit.useCase
        val product = u.products.first()
        waitFor(product.name)
        waitFor(payCopy(u).test)
        tap("${shopCopy(u).buy}: ${product.name}")
        type(io.meethour.starterkit.kit.makeFill(u)(u.copy.book.name.ifEmpty { "Your name" }, emptyMap()), "Sam Lee")
        type(io.meethour.starterkit.kit.makeFill(u)(u.copy.book.email.ifEmpty { "E-mail" }, emptyMap()), "sam@example.com")
        tap("Pay ${formatMoney(product.price, product.currency)}")
        waitFor(shopCopy(u).ordered)
        val order = server.calls.first { it.path == "/api/kit/orders" }
        assertTrue(order.body!!.contains("\"productId\":\"${product.id}\""))
        assertTrue(order.body!!.contains("\"email\":\"sam@example.com\""))
        assertEquals("order-token-1", platform.secure.get("kit.orders")?.let { Regex("\"token\":\"([^\"]+)\"").find(it)?.groupValues?.get(1) })
    }

    @Test
    fun observesACallSilently() {
        val model = start("quality-review", Screen.Host, signedIn = true)
        val u = model.state.kit.useCase
        tap(observerCopy(u).button)
        assertTrue("the meeting did not open", settle { platform.meetings.launched.isNotEmpty() })
        val o = platform.meetings.launched.single()
        assertEquals(true, o.audioMuted)
        assertEquals(true, o.videoMuted)
        assertEquals(false, o.featureFlags["invite.enabled"])
        assertEquals(false, o.featureFlags["recording.enabled"])
        waitFor(observerCopy(u).visible)
        assertTrue(server.calls.any { it.path == "/api/kit/host/sessions/s_1/observe" && it.headers["X-Host-Code"] == "demo" })
    }

    @Test
    fun theHostAdmitsAWaitingGuestAndStarts() {
        val model = start("telehealth", Screen.Host, signedIn = true)
        val u = model.state.kit.useCase
        val admit = io.meethour.starterkit.kit.makeFill(u)(u.copy.host.admit, emptyMap())
        tap(admit)
        waitFor("Jordan Reyes can join now.")
        assertTrue(server.calls.any { it.path == "/api/kit/host/bookings/b_2/admit" && it.method == "POST" })
        val start = io.meethour.starterkit.kit.makeFill(u)(u.copy.host.join, emptyMap())
        node(start)
        compose.onAllNodes(hasContentDescription(start)).fetchSemanticsNodes().size.let { assertTrue(it >= 1) }
        compose.onAllNodes(hasContentDescription(start))[compose.onAllNodes(hasContentDescription(start)).fetchSemanticsNodes().size - 1].performScrollTo().performClick()
        assertTrue("the meeting did not open", settle { platform.meetings.launched.isNotEmpty() })
        assertEquals(null, platform.meetings.launched.single().audioMuted)
    }

    @Test
    fun whiteLabelHasNoMeetHourCredit() {
        start("white-label", Screen.Home)
        waitFor("Photo: Unsplash")
        assertFalse(shows("Video meetings by Meet Hour"))
    }

    @Test
    fun theWebinarPlanBadgeShowsOnTheHostDashboard() {
        start("webinar", Screen.Host, signedIn = true)
        waitFor("Needs the Meet Hour Webinar plan in live mode")
    }
}
