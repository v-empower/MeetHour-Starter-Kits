package io.meethour.starterkit

import io.meethour.starterkit.kit.Booking
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.JoinConference
import io.meethour.starterkit.kit.Kit
import io.meethour.starterkit.kit.KitPayments
import io.meethour.starterkit.kit.Scheme
import io.meethour.starterkit.kit.Session
import io.meethour.starterkit.kit.UseCase
import io.meethour.starterkit.kit.WaitingAction
import io.meethour.starterkit.kit.bookModel
import io.meethour.starterkit.kit.catalogProducts
import io.meethour.starterkit.kit.contrast
import io.meethour.starterkit.kit.demoCopy
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.kit.homeModel
import io.meethour.starterkit.kit.hostModel
import io.meethour.starterkit.kit.observeModel
import io.meethour.starterkit.kit.observerCopy
import io.meethour.starterkit.kit.payCopy
import io.meethour.starterkit.kit.seatsLabel
import io.meethour.starterkit.kit.shopModel
import io.meethour.starterkit.kit.tokens
import io.meethour.starterkit.kit.visitModel
import io.meethour.starterkit.kit.waitingModel
import io.meethour.starterkit.meeting.IGNORED_FLAGS
import io.meethour.starterkit.meeting.OBSERVER_OFF
import io.meethour.starterkit.meeting.asBool
import io.meethour.starterkit.meeting.meetHourOptions
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases), in light and
 * dark: the theme tokens, and what each screen shows (kit/Screens.kt, the models the Compose screens render): home,
 * booking, waiting room with the payment step, the meeting (SDK options), the host dashboard, the shop and the silent
 * observer. One test per theme runs its 18 use cases; a failure names the cell ("<theme> × <use case>").
 */
class ScreenMatrixTest {
    @Test
    fun coversEveryCell() {
        assertEquals(23, TestKit.themes.size)
        assertEquals(18, TestKit.useCases.size)
        var cells = 0
        for (t in TestKit.themes) for (u in TestKit.useCases) cells++
        assertEquals(414, cells)
    }

    @Test fun education() = theme("education")
    @Test fun elearning() = theme("elearning")
    @Test fun hospital() = theme("hospital")
    @Test fun clinic() = theme("clinic")
    @Test fun dental() = theme("dental")
    @Test fun therapy() = theme("therapy")
    @Test fun yoga() = theme("yoga")
    @Test fun fitness() = theme("fitness")
    @Test fun corporate() = theme("corporate")
    @Test fun coaching() = theme("coaching")
    @Test fun legal() = theme("legal")
    @Test fun nonprofit() = theme("nonprofit")
    @Test fun faith() = theme("faith")
    @Test fun events() = theme("events")
    @Test fun restaurant() = theme("restaurant")
    @Test fun realestate() = theme("realestate")
    @Test fun salon() = theme("salon")
    @Test fun travel() = theme("travel")
    @Test fun petcare() = theme("petcare")
    @Test fun music() = theme("music")
    @Test fun kids() = theme("kids")
    @Test fun tech() = theme("tech")
    @Test fun myBrand() = theme("my-brand")

    private fun theme(key: String) {
        val problems = mutableListOf<String>()
        for (useCase in TestKit.useCases) {
            try {
                cell(key, useCase)
            } catch (e: Throwable) {
                problems += "$key × $useCase: ${e.message}"
            }
        }
        if (problems.isNotEmpty()) fail(problems.joinToString("\n"))
    }

    /** What the kit server's GET /api/kit/config says about payments for this use case (no Stripe key: test payments). */
    private fun serverPayments(u: UseCase): KitPayments? {
        val p = u.payment ?: return null
        return KitPayments("test", p.mode, if (p.mode == "booking") p.price else null, p.currency, p.label.ifEmpty { null })
    }

    /** Every text a model shows is there and filled in: no "{noun}" left, no "null". */
    private fun filled(value: Any?, path: String) {
        when (value) {
            is String -> {
                if (Regex("\\{\\w+\\}").containsMatchIn(value)) fail("$path has an unfilled placeholder: \"$value\"")
                if (Regex("\\bnull\\b|\\bundefined\\b|NaN").containsMatchIn(value)) fail("$path shows \"$value\"")
            }
            is List<*> -> value.forEachIndexed { i, v -> filled(v, "$path[$i]") }
            is Pair<*, *> -> { filled(value.first, "$path.first"); filled(value.second, "$path.second") }
            is io.meethour.starterkit.kit.Item -> { filled(value.title, "$path.title"); filled(value.text, "$path.text") }
        }
    }

    private fun nonEmpty(vararg texts: String?) {
        for (t in texts) assertTrue(!t.isNullOrBlank(), "empty text")
    }

    private fun session(u: UseCase) = Session(
        id = "s_1", title = "Test ${u.session.noun}", kind = if (u.flow == "one_to_one") "slot" else if (u.flow == "queue") "queue" else u.flow,
        startsAt = "2026-12-31T10:00:00Z", durationMin = u.session.durationMin, capacity = u.session.capacity, seatsLeft = 3,
        status = "scheduled", hasMeeting = true,
    )

    private fun booking(u: UseCase, status: String? = null, paymentStatus: String? = null): Booking {
        val paid = u.payment?.mode == "booking"
        return Booking(
            id = "b_1", sessionId = "s_1", name = "Jordan Reyes", email = "jordan@example.com",
            status = status ?: if (u.flow == "queue") "waiting" else "booked",
            paymentStatus = paymentStatus ?: if (paid) "unpaid" else "none",
            amount = if (paid) u.payment!!.price else null, currency = if (paid) u.payment!!.currency else null,
            createdAt = "2026-12-31T09:00:00Z", updatedAt = "2026-12-31T09:00:00Z",
        )
    }

    /** A join answer the way the kit server builds it from the use case's conference preset. */
    private fun joinFor(u: UseCase, role: String = "guest", observerVisible: Boolean = false): Join {
        val preset = u.conference ?: JsonObject(emptyMap())
        return Join(
            domain = "meethour.io", meetingId = "MHR261231001", jwt = "eyJ.test.sig", passcode = "k3Q9xT2mPa", displayName = "Jordan Reyes",
            role = role, demo = true, expiresAt = "2026-12-31T10:10:00Z", observerVisible = observerVisible,
            conference = JoinConference(
                toolbar = preset["toolbar"]?.jsonArray?.map { (it as JsonPrimitive).content } ?: emptyList(),
                config = preset["config"]?.jsonObject ?: JsonObject(emptyMap()),
                featureFlags = JsonObject(mapOf("chat.enabled" to JsonPrimitive(true), "raise-hand.enabled" to JsonPrimitive(true))),
            ),
        )
    }

    private fun cell(themeKey: String, useCaseKey: String) {
        val kit: Kit = TestKit.kit(themeKey, useCaseKey)
        val u = kit.useCase
        assertEquals(themeKey, kit.theme.key)
        assertEquals(useCaseKey, u.key)
        if (themeKey == "my-brand") {
            assertEquals("Acme Care", kit.appName)
            assertEquals("#7c3aed", kit.theme.colors.primary)
        }
        val payments = serverPayments(u)
        val sellsBookings = u.payment?.mode == "booking"
        val sellsProducts = u.payment?.mode == "products"

        // Theme tokens, light and dark: every text readable.
        val tk = tokens(kit.theme.colors)
        for (scheme in Scheme.entries) {
            val t = tk[scheme].asMap()
            for ((what, rule) in ThemeTokensTest.READABLE) {
                val value = contrast(t.getValue(rule.first), t.getValue(rule.second))
                if (value < rule.third) fail("$scheme: $what ${t[rule.first]} on ${t[rule.second]} is $value:1, needs ${rule.third}:1")
            }
        }

        for (mode in listOf("demo", "live")) {
            // Home: theme texts, the use case's call to action, the shop, the credit line.
            val home = homeModel(kit, payments, mode)
            filled(home.kicker, "home.kicker"); filled(home.cta, "home.cta"); filled(home.steps, "home.steps"); filled(home.features, "home.features")
            filled(home.videoFeatures, "home.videoFeatures"); filled(home.credit, "home.credit"); filled(home.hostLink, "home.hostLink")
            nonEmpty(home.kicker, home.title, home.lead, home.cta, home.featuresTitle, home.videoTitle, home.summary)
            assertEquals(kit.theme.texts.features.size, home.features.size)
            assertTrue(home.steps.isNotEmpty())
            assertEquals(if (u.flow == "queue" || "book" in u.pages) "book" else "host", home.ctaTarget)
            assertEquals(sellsProducts, home.shop)
            assertEquals(!u.whiteLabel, home.credit.contains("Meet Hour"))
            assertEquals(mode == "demo", home.demoBanner != null)

            // Booking: the picker for the flow, the form, the price of paid bookings.
            if (home.ctaTarget == "book") {
                val book = bookModel(u, payments)
                for (t in listOf(book.title, book.intro, book.pickerTitle, book.noSlots, book.name, book.email, book.submit, book.notes, book.price)) filled(t, "book")
                nonEmpty(book.title, book.name, book.email, book.submit)
                assertEquals(when (u.flow) { "one_to_one" -> "slots"; "queue" -> "none"; else -> "sessions" }, book.picker)
                assertEquals(sellsBookings, book.price != null)
                if (sellsBookings) assertTrue(book.price!!.endsWith(formatMoney(u.payment!!.price, u.payment!!.currency)))
                if (book.picker == "sessions") { filled(seatsLabel(u, 3), "seats"); filled(seatsLabel(u, 0), "full") }
            }

            // Waiting room: pay first for paid bookings, else check in / wait / join by the use case's rules.
            val s = session(u)
            val first = waitingModel(u, booking(u), s, payments, mode)
            filled(first.title, "waiting.title"); filled(first.text, "waiting.text"); filled(first.button, "waiting.button"); filled(first.rows, "waiting.rows")
            nonEmpty(first.title, first.text)
            if (mode == "demo") assertEquals(demoCopy(u).booked, first.demoNote) else assertNull(first.demoNote)
            if (sellsBookings) {
                assertEquals(WaitingAction.Pay, first.action)
                assertEquals("Pay ${formatMoney(u.payment!!.price, u.payment!!.currency)}", first.button)
                assertEquals(payCopy(u).test, first.testNotice)
                assertEquals(payCopy(u).unpaid, first.paymentBadge)
                val paid = waitingModel(u, booking(u, paymentStatus = "paid"), s, payments, mode)
                assertTrue(paid.action != WaitingAction.Pay)
                assertEquals(payCopy(u).paid, paid.paymentBadge)
            } else if (u.admit) {
                assertEquals(if (u.flow == "queue") WaitingAction.Wait else WaitingAction.Checkin, first.action)
                assertTrue(waitingModel(u, booking(u, status = "admitted"), s, payments, mode).autoOpen)
                assertNull(first.paymentBadge)
            } else {
                assertEquals(WaitingAction.Open, first.action)
                assertFalse(first.autoOpen)
            }

            // Host dashboard: plan badge, observer, orders, adding sessions, "Scheduled on Meet Hour" in live mode.
            val host = hostModel(u, payments, mode)
            for (t in listOf(host.title, host.waitingTitle, host.upcomingTitle, host.admit, host.join, host.empty, host.planBadge, host.observeButton, host.ordersTitle, host.modeLine)) filled(t, "host")
            nonEmpty(host.title, host.upcomingTitle, host.join)
            assertEquals(u.plan == "webinar", host.planBadge != null)
            assertEquals(u.observer, host.observeButton == observerCopy(u).button)
            assertEquals(sellsProducts, host.ordersTitle != null)
            assertEquals(u.flow == "group" || u.flow == "webinar", host.canAdd)
            assertEquals(mode == "live", host.scheduled(s) != null)
            assertEquals(if (sellsBookings) "Jordan Reyes (${payCopy(u).unpaid})" else "Jordan Reyes", host.guestLine(booking(u)))
        }

        // The meeting: the bar, the shop button, the SDK options (only flags the SDK acts on, the preset's pre-join).
        val visit = visitModel(u, payments)
        filled(visit.title, "visit.title"); filled(visit.leave, "visit.leave"); filled(visit.ended, "visit.ended")
        nonEmpty(visit.title, visit.leave, visit.ended)
        assertEquals(sellsProducts, visit.shopButton != null)
        val join = joinFor(u)
        val options = meetHourOptions(join)
        assertEquals("https://meethour.io", options.serverUrl)
        assertEquals("MHR261231001", options.room)
        assertEquals("eyJ.test.sig", options.token)
        assertEquals("k3Q9xT2mPa", options.pcode)
        for (f in IGNORED_FLAGS) assertFalse(f in options.featureFlags, "$f sent to the SDK")
        assertEquals(asBool(u.conference?.get("config")?.jsonObject?.get("prejoinPageEnabled")) != false, options.prejoinPageEnabled)
        if (u.whiteLabel) assertFalse(options.prejoinPageEnabled)

        // Shop (live shopping, fundraising).
        if (sellsProducts) {
            val products = catalogProducts(u)
            assertTrue(products.isNotEmpty())
            val shop = shopModel(u, payments, products)
            filled(shop.title, "shop.title"); filled(shop.items.map { it.name + it.price + it.buyLabel }, "shop.items")
            assertEquals(products.size, shop.items.size)
            assertEquals(payCopy(u).test, shop.testNotice)
            assertEquals("Pay ${formatMoney(products[0].price * 2, products[0].currency)}", shop.orderButton(payCopy(u), products[0], 2))
            assertEquals(if (u.key == "fundraising") "heart" else "shopping-bag", shop.icon)
        }

        // Silent observer (quality review): the notice, microphone and camera off, no invite / recording / streaming.
        if (u.observer) {
            val demo = observeModel(u, joinFor(u, role = "observer", observerVisible = true))
            assertEquals(observerCopy(u).visible, demo.notice)
            assertEquals(observerCopy(u).hint, observeModel(u, joinFor(u, role = "observer")).notice)
            assertEquals(true, demo.options.audioMuted)
            assertEquals(true, demo.options.videoMuted)
            for (f in OBSERVER_OFF) assertEquals(false, demo.options.featureFlags[f], f)
        }
        assertNotNull(kit.theme.icon)
    }
}
