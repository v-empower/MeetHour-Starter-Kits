package io.meethour.starterkit

import io.meethour.starterkit.kit.KitConfig
import io.meethour.starterkit.kit.KitJson
import io.meethour.starterkit.kit.fillWith
import io.meethour.starterkit.kit.formatClock
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.kit.hasBooking
import io.meethour.starterkit.kit.kitFromServer
import io.meethour.starterkit.kit.makeFill
import io.meethour.starterkit.kit.nextDays
import io.meethour.starterkit.kit.nextWeekdays
import io.meethour.starterkit.kit.paidBookings
import io.meethour.starterkit.kit.parseKitConfig
import io.meethour.starterkit.kit.photoUrl
import io.meethour.starterkit.kit.resolveKit
import io.meethour.starterkit.kit.sellsProducts
import io.meethour.starterkit.kit.vars
import io.meethour.starterkit.kit.ymd
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.util.Locale

class KitTest {
    private val catalog = TestKit.catalog

    @Test
    fun fillsKnownWordsAndCapitalisesTheFirstLetter() {
        assertEquals("Clinician dashboard", fillWith("{host} dashboard", mapOf("host" to "clinician")))
        assertEquals("Book a video visit", fillWith("Book a video {noun}", mapOf("noun" to "visit")))
        assertEquals("3 seats left", fillWith("{count} seats left", mapOf("count" to 3)))
    }

    @Test
    fun leavesUnknownWordsAndCopesWithNothing() {
        assertEquals("Starts {time}", fillWith("Starts {time}", emptyMap()))
        assertEquals("", fillWith(null, emptyMap()))
        assertEquals("", fillWith("", mapOf("noun" to "x")))
    }

    @Test
    fun fillsEveryTextOfEveryUseCaseWithItsOwnWords() {
        assertEquals(18, catalog.useCases.size)
        val placeholders = Regex("""\{(noun|nounPlural|host|guest|time|title|count|amount)\}""")
        for (u in catalog.useCases.values) {
            val f = makeFill(u)
            val c = u.copy
            val texts = listOf(c.cta) + c.steps.flatten() +
                listOf(c.book.title, c.book.intro, c.book.slots, c.book.noSlots, c.book.name, c.book.email, c.book.submit, c.book.done, c.book.doneText) +
                listOfNotNull(c.book.notes, c.book.seats, c.book.full) +
                listOf(c.host.title, c.host.waiting, c.host.upcoming, c.host.admit, c.host.join, c.host.empty) +
                listOf(c.visit.title, c.visit.leave, c.visit.ended, c.waiting.title, c.waiting.text, c.waiting.admitted, c.waiting.checkin) +
                listOf(c.pay.title, c.pay.button, c.pay.test, c.shop.title, c.shop.buy, c.observer.button, c.observer.visible) + c.plan.values
            for (text in texts) {
                val out = f(text, mapOf("time" to "Wed 30 Dec, 10:00", "title" to "Yoga", "count" to 2, "amount" to "$25.00"))
                assertFalse("${u.key}: $out", placeholders.containsMatchIn(out))
            }
        }
    }

    @Test
    fun usesTheUseCaseNounsAndLabels() {
        val tele = catalog.useCases.getValue("telehealth")
        assertEquals(mapOf("noun" to "visit", "nounPlural" to "visits", "host" to "clinician", "guest" to "patient"), vars(tele))
        val support = catalog.useCases.getValue("support")
        assertEquals("${support.hostLabel} queue", makeFill(support)(support.copy.host.title, emptyMap()))
    }

    @Test
    fun readsTheThemeAndUseCaseFromKitConfigWithTheThemesDefaultUseCase() {
        assertEquals("telehealth", resolveKit(catalog, KitConfig(theme = "clinic", useCase = "telehealth")).useCase.key)
        assertEquals("paid-sessions", resolveKit(catalog, KitConfig(theme = "yoga")).useCase.key)
        assertEquals("clinic", resolveKit(catalog, KitConfig(theme = "nope")).theme.key)
        assertEquals("Bright Smiles", resolveKit(catalog, KitConfig(theme = "dental", appName = "Bright Smiles")).appName)
        assertEquals("Clinic", resolveKit(catalog, parseKitConfig("""{"theme":"clinic","useCase":"telehealth","stacks":{},"apiPort":3000}""")).appName)
        assertEquals(3000, parseKitConfig("""{"theme":"clinic","apiPort":3000}""").apiPort)
        assertEquals(KitConfig(), parseKitConfig("not json"))
    }

    @Test
    fun buildsMyBrandKitsOnTheCorporateTheme() {
        val brand = buildJsonObject {
            put("name", "Acme Care")
            putJsonObject("colors") { put("primary", "#123456"); put("primary_hover", "#234567"); put("dark", "#012345"); put("accent", "#ff9900") }
            putJsonObject("texts") { put("text1", "Care that comes to you"); put("title", "") }
        }
        val kit = resolveKit(catalog, KitConfig(theme = "my-brand", brand = brand))
        val corporate = catalog.themes.first { it.key == "corporate" }
        assertEquals("my-brand", kit.theme.key)
        assertEquals("Acme Care", kit.appName)
        assertEquals("#123456", kit.theme.colors.primary)
        assertEquals("Care that comes to you", kit.theme.texts.text1)
        assertEquals(corporate.texts.title, kit.theme.texts.title)
    }

    @Test
    fun takesTheThemeUseCaseAndNameFromTheKitServer() {
        val dental = KitJson.encodeToJsonElement(catalog.themes.first { it.key == "dental" }).jsonObject
        val classroom = KitJson.encodeToJsonElement(catalog.useCases.getValue("classroom")).jsonObject
        val kit = kitFromServer(dental, classroom, "Bright Smiles")!!
        assertEquals("dental", kit.theme.key)
        assertEquals("group", kit.useCase.flow)
        assertEquals("Bright Smiles", kit.appName)
        assertEquals(catalog.themes.first { it.key == "dental" }.name, kitFromServer(dental, classroom, null)!!.appName)
    }

    @Test
    fun ignoresAServerAnswerThatIsNotAKit() {
        val tele = KitJson.encodeToJsonElement(catalog.useCases.getValue("telehealth")).jsonObject
        val theme = KitJson.encodeToJsonElement(catalog.themes[0]).jsonObject
        assertNull(kitFromServer(null, null, null))
        assertNull(kitFromServer(JsonObject(mapOf("key" to JsonPrimitive("x"))), tele, null))
        assertNull(kitFromServer(theme, JsonObject(mapOf("key" to JsonPrimitive("y"))), null))
    }

    @Test
    fun findsTheThemePhotoOnTheKitServer() {
        val clinic = catalog.themes.first { it.key == "clinic" }
        assertEquals("http://10.0.2.2:3000/themes/clinic.jpg", photoUrl(clinic, "http://10.0.2.2:3000/"))
        assertEquals("https://cdn.example.com/p.jpg", photoUrl(clinic.copy(photo = "https://cdn.example.com/p.jpg"), "http://localhost:3000"))
        assertNull(photoUrl(clinic.copy(photo = ""), "http://localhost:3000"))
    }

    @Test
    fun knowsWhichKitsBookPayAndSell() {
        val u = catalog.useCases
        assertTrue(hasBooking(u.getValue("telehealth")))
        assertTrue(hasBooking(u.getValue("support")))
        assertTrue(hasBooking(u.getValue("live-shopping"))) // viewers register before the show
        assertTrue(paidBookings(u.getValue("paid-sessions")))
        assertTrue(paidBookings(u.getValue("marketplace")))
        assertFalse(paidBookings(u.getValue("telehealth")))
        assertTrue(sellsProducts(u.getValue("live-shopping")))
        assertTrue(sellsProducts(u.getValue("fundraising")))
        assertTrue(u.getValue("quality-review").observer)
        assertTrue(u.getValue("white-label").whiteLabel)
        assertEquals("webinar", u.getValue("town-hall").plan)
    }

    @Test
    fun listsWeekdaysOnlyAndPlainDays() {
        val friday = LocalDate.of(2026, 12, 25)
        assertEquals(listOf("2026-12-25", "2026-12-28", "2026-12-29"), nextWeekdays(3, friday).map(::ymd))
        assertEquals(listOf("2026-12-25", "2026-12-26", "2026-12-27"), nextDays(3, friday).map(::ymd))
    }

    @Test
    fun formatsTimesInTheKitTimeZone() {
        assertEquals("Wed 30 Dec, 10:00", formatTime("2026-12-30T10:00:00Z", "UTC"))
        assertEquals("Wed 30 Dec, 10:00", formatTime("2026-12-30T10:00:00.000Z", "UTC"))
        assertEquals("Wed 30 Dec, 11:00", formatTime("2026-12-30T10:00:00+00:00", "Europe/Paris"))
        assertEquals("10:30", formatClock("2026-12-30T10:30:00Z", "UTC", Locale.UK))
        assertEquals("", formatTime("not a date", "UTC"))
        assertNotEquals("", formatTime("2026-12-30T10:00:00Z", "Not/AZone"))
    }

    @Test
    fun formatsMoneyInMinorUnits() {
        assertEquals("$25.00", formatMoney(2500, "USD"))
        assertEquals("$64.00", formatMoney(6400, "usd"))
        assertTrue(formatMoney(3200, "EUR").contains("32.00"))
        assertTrue(formatMoney(1000, "JPY").contains("1,000"))
    }
}
