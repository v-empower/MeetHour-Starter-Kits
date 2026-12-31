package io.meethour.starterkit

import io.meethour.starterkit.kit.Booking
import io.meethour.starterkit.kit.KitPayments
import io.meethour.starterkit.kit.Order
import io.meethour.starterkit.kit.Outcome
import io.meethour.starterkit.kit.PayCopy
import io.meethour.starterkit.kit.Payments
import io.meethour.starterkit.kit.Price
import io.meethour.starterkit.kit.Session
import io.meethour.starterkit.kit.bookingPrice
import io.meethour.starterkit.kit.buyerProblem
import io.meethour.starterkit.kit.clampQuantity
import io.meethour.starterkit.kit.demoBookedNote
import io.meethour.starterkit.kit.dayLabels
import io.meethour.starterkit.kit.fillWith
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.kit.isTestPayments
import io.meethour.starterkit.kit.nextWeekdays
import io.meethour.starterkit.kit.orderOutcome
import io.meethour.starterkit.kit.orderTotal
import io.meethour.starterkit.kit.parseInstant
import io.meethour.starterkit.kit.payCopy
import io.meethour.starterkit.kit.payLabel
import io.meethour.starterkit.kit.payOutcome
import io.meethour.starterkit.kit.planBadge
import io.meethour.starterkit.kit.resolvePayments
import io.meethour.starterkit.kit.scheduledLabel
import io.meethour.starterkit.kit.sellsBookings
import io.meethour.starterkit.kit.sellsProducts
import kotlinx.datetime.DayOfWeek
import kotlinx.datetime.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Texts, times, money and the use case features of kit API 1.1 (payments, shop, observer, plans, demo notes). */
class FeaturesTest {
    private val u = { key: String -> TestKit.catalog.useCases.getValue(key) }

    @Test
    fun fillsTextsLikeTheWebKit() {
        assertEquals("Book a visit with your clinician", fillWith("book a {noun} with your {host}", mapOf("noun" to "visit", "host" to "clinician")))
        assertEquals("Keep {unknown}", fillWith("keep {unknown}", emptyMap()))
        assertEquals("", fillWith(null, emptyMap()))
    }

    @Test
    fun formatsTimesAndDays() {
        assertEquals("Wed 30 Dec, 10:00", formatTime("2026-12-30T10:00:00Z", "UTC"))
        assertEquals("Wed 30 Dec, 11:00", formatTime("2026-12-30T10:00:00Z", "Europe/Paris"))
        assertEquals("Wed 30 Dec, 10:00", formatTime("2026-12-30T11:00:00+01:00", "UTC"))
        assertEquals("", formatTime("not a time"))
        assertNull(parseInstant(""))
        assertEquals("Wed" to "30 Dec", dayLabels(LocalDate(2026, 12, 30)))
        val days = nextWeekdays(7, LocalDate(2026, 12, 31))
        assertEquals(7, days.size)
        assertTrue(days.none { it.dayOfWeek == DayOfWeek.SATURDAY || it.dayOfWeek == DayOfWeek.SUNDAY })
        assertEquals(LocalDate(2027, 1, 1), days[1])
        assertEquals(LocalDate(2027, 1, 4), days[2])
    }

    @Test
    fun formatsMoneyInMinorUnits() {
        assertEquals("$25.00", formatMoney(2500, "USD"))
        assertEquals("$25.00", formatMoney(2500, "usd"))
        assertEquals("€32.00", formatMoney(3200, "EUR"))
        assertEquals("£1,234.50", formatMoney(123450, "GBP"))
        assertEquals("¥500", formatMoney(500, "JPY"))
        assertEquals("1.500 KWD", formatMoney(1500, "KWD"))
        assertEquals("9.00 SEK", formatMoney(900, "SEK"))
        assertEquals("$0.05", formatMoney(5, null))
    }

    @Test
    fun knowsHowEachUseCaseTakesPayments() {
        val paid = u("paid-sessions")
        val shop = u("live-shopping")
        val none = u("telehealth")
        // Before the server answers: from the use case, provider unknown.
        assertEquals(KitPayments(null, "booking", 2500, "USD", "Seat"), resolvePayments(paid, null, serverAnswered = false))
        assertTrue(sellsProducts(resolvePayments(shop, null, false)))
        assertNull(resolvePayments(none, null, false))
        // The server's answer wins, also when it says there are none.
        val stripe = resolvePayments(paid, Payments("stripe", "booking", 4000, "EUR", "Seat"), serverAnswered = true)
        assertEquals(4000L, stripe?.price)
        assertFalse(isTestPayments(stripe))
        assertTrue(isTestPayments(resolvePayments(paid, Payments("test", "booking", 2500, "USD", "Seat"), true)))
        assertNull(resolvePayments(paid, null, serverAnswered = true))
        assertTrue(sellsBookings(resolvePayments(u("marketplace"), null, false)))
    }

    @Test
    fun pricesAndPaysBookings() {
        val booking = Booking(id = "b_1", paymentStatus = "unpaid", amount = 2500, currency = "USD")
        val p = KitPayments("test", "booking", 9900, "EUR", "Seat")
        assertEquals(Price(2500, "USD"), bookingPrice(booking, p))
        assertEquals(Price(9900, "EUR"), bookingPrice(booking.copy(amount = null, currency = null), p))
        assertNull(bookingPrice(booking.copy(amount = null), null))
        assertEquals("Pay $25.00", payLabel(PayCopy(), Price(2500, "USD")))
        assertEquals("Pay", payLabel(PayCopy(), null))
        assertEquals(Outcome.Paid, payOutcome(booking.copy(paymentStatus = "paid"), null))
        assertEquals(Outcome.Checkout("https://checkout.stripe.com/c/pay/cs_1"), payOutcome(booking, "https://checkout.stripe.com/c/pay/cs_1"))
        assertEquals(Outcome.Pending, payOutcome(booking, "javascript:alert(1)"))
    }

    @Test
    fun ordersProducts() {
        assertEquals(1, clampQuantity(0))
        assertEquals(10, clampQuantity(99))
        assertEquals(1, clampQuantity(null))
        assertEquals(6400L, orderTotal(3200, 2))
        val order = Order(id = "o_1", status = "unpaid")
        assertEquals(Outcome.Paid, orderOutcome(order.copy(status = "paid"), "https://checkout.stripe.com/x"))
        assertEquals(Outcome.Checkout("https://checkout.stripe.com/x"), orderOutcome(order, "https://checkout.stripe.com/x"))
        assertEquals(Outcome.Pending, orderOutcome(order, null))
        assertEquals("Please enter your name.", buyerProblem(" ", "a@example.com"))
        assertEquals("Please enter a valid e-mail address.", buyerProblem("Sam", "sam@"))
        assertEquals("", buyerProblem("Sam", "sam@example.com"))
    }

    @Test
    fun usesTheCatalogTextsWithDefaultsUnderEmptyOnes() {
        val paid = u("paid-sessions")
        assertEquals("Test payment: no money is taken.", payCopy(paid).test)
        val blank = paid.copy(copy = paid.copy.copy(pay = PayCopy(title = "", button = "")))
        assertEquals("Payment", payCopy(blank).title)
        assertEquals("Pay {amount}", payCopy(blank).button)
    }

    @Test
    fun showsThePlanBadgeTheDemoNoteAndScheduledOnMeetHour() {
        assertEquals("Needs the Meet Hour Webinar plan in live mode", planBadge(u("webinar")))
        assertEquals("Needs the Meet Hour Webinar plan in live mode", planBadge(u("live-shopping")))
        assertNull(planBadge(u("telehealth")))
        assertTrue(demoBookedNote(u("telehealth"), "demo")!!.startsWith("Demo mode: no Meet Hour account is connected"))
        assertNull(demoBookedNote(u("telehealth"), "live"))
        val s = Session(id = "s_1", hasMeeting = true)
        assertEquals("Scheduled on Meet Hour", scheduledLabel(u("classroom"), "live", s))
        assertNull(scheduledLabel(u("classroom"), "demo", s))
        assertNull(scheduledLabel(u("classroom"), "live", s.copy(hasMeeting = false)))
    }
}
