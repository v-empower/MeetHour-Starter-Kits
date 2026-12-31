package io.meethour.starterkit

import io.meethour.starterkit.kit.KitConfig
import io.meethour.starterkit.kit.KitJson
import io.meethour.starterkit.kit.hasBooking
import io.meethour.starterkit.kit.kitFromServer
import io.meethour.starterkit.kit.parseKitConfig
import io.meethour.starterkit.kit.photoUrl
import io.meethour.starterkit.kit.resolveKit
import io.meethour.starterkit.storage.KitStore
import io.meethour.starterkit.storage.MemoryValues
import io.meethour.starterkit.storage.SavedBooking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The kit this app is: theme and use case from kit.config.json and the catalog, or from the kit server. */
class KitTest {
    private val catalog = TestKit.catalog

    @Test
    fun hasThe22ThemesAnd18UseCases() {
        assertEquals(22, catalog.themes.size)
        assertEquals(18, catalog.useCases.size)
        assertEquals(23, TestKit.themes.size)
    }

    @Test
    fun resolvesThemeAndUseCaseFromKitConfig() {
        val kit = resolveKit(catalog, parseKitConfig("""{"theme":"yoga","useCase":"classroom","apiPort":3930}"""))
        assertEquals("yoga", kit.theme.key)
        assertEquals("classroom", kit.useCase.key)
        assertEquals(kit.theme.name, kit.appName)
        assertEquals(3930, parseKitConfig("""{"apiPort":3930}""").apiPort)
        // Unknown keys fall back: clinic, the theme's default use case, telehealth.
        assertEquals("clinic", resolveKit(catalog, KitConfig(theme = "nope")).theme.key)
        assertEquals("telehealth", resolveKit(catalog, KitConfig(theme = "clinic", useCase = "nope")).useCase.key)
        assertEquals(KitConfig(), parseKitConfig("not json"))
    }

    @Test
    fun buildsMyBrandOnTheCorporateTheme() {
        val kit = TestKit.kit("my-brand", "telehealth")
        assertEquals("my-brand", kit.theme.key)
        assertEquals("Acme Care", kit.appName)
        assertEquals("#7c3aed", kit.theme.colors.primary)
        assertEquals("Care from Acme, wherever you are", kit.theme.texts.text1)
        val corporate = catalog.themes.first { it.key == "corporate" }
        assertEquals(corporate.texts.text2, kit.theme.texts.text2)
        assertEquals("Mine", resolveKit(catalog, KitConfig(theme = "my-brand", appName = "Mine", brand = TestKit.brand)).appName)
    }

    @Test
    fun takesTheKitFromTheServerWhenItIsComplete() {
        val theme = KitJson.encodeToJsonElement(catalog.themes.first { it.key == "fitness" }).jsonObject
        val useCase = KitJson.encodeToJsonElement(catalog.useCases.getValue("support")).jsonObject
        val kit = kitFromServer(theme, useCase, "Gym")
        assertNotNull(kit)
        assertEquals("fitness", kit.theme.key)
        assertEquals("queue", kit.useCase.flow)
        assertEquals("Gym", kit.appName)
        assertNull(kitFromServer(JsonObject(emptyMap()), useCase, null))
        assertNull(kitFromServer(theme, null, null))
    }

    @Test
    fun knowsWhereBookingLeadsAndWhereThePhotoIs() {
        assertTrue(hasBooking(catalog.useCases.getValue("support")))
        assertTrue(hasBooking(catalog.useCases.getValue("telehealth")))
        val clinic = catalog.themes.first { it.key == "clinic" }
        assertEquals("http://localhost:3930/${clinic.photo.trimStart('/')}", photoUrl(clinic, "http://localhost:3930/"))
        assertEquals("https://cdn.example.com/a.jpg", photoUrl(clinic.copy(photo = "https://cdn.example.com/a.jpg"), "http://x"))
        assertNull(photoUrl(clinic.copy(photo = ""), "http://x"))
    }

    @Test
    fun keepsBookingsOrdersTheHostCodeAndTheServerOnTheDevice() {
        val store = KitStore(MemoryValues())
        assertNull(store.getHostCode())
        store.setHostCode("demo")
        assertEquals("demo", store.getHostCode())
        store.clearHostCode()
        assertNull(store.getHostCode())

        for (i in 1..7) store.saveBooking(SavedBooking("b_$i", "Visit $i", "2026-12-30T10:00:00Z", 30), "tok$i")
        assertEquals(listOf("b_7", "b_6", "b_5", "b_4", "b_3"), store.listBookings().map { it.id })
        assertEquals("tok7", store.getBookingToken("b_7"))
        assertNull(store.getBookingToken("b_1"))
        store.forgetBooking("b_7")
        assertNull(store.getBookingToken("b_7"))
        assertEquals("b_6", store.listBookings().first().id)

        store.saveOrder("o_1", "ot1")
        store.saveOrder("o_2", "ot2")
        store.saveOrder("o_1", "ot1b")
        assertEquals(listOf("o_2" to "ot2", "o_1" to "ot1b"), store.listOrders().map { it.id to it.token })

        assertNull(store.getApiBase())
        store.setApiBase("http://192.168.1.20:3930")
        assertEquals("http://192.168.1.20:3930", store.getApiBase())
        store.clearApiBase()
        assertNull(store.getApiBase())
    }
}
