package io.meethour.starterkit

import io.meethour.starterkit.api.HttpRequest
import io.meethour.starterkit.api.HttpResponse
import io.meethour.starterkit.api.HttpTransport
import io.meethour.starterkit.kit.Catalog
import io.meethour.starterkit.kit.KitConfig
import io.meethour.starterkit.kit.KitJson
import io.meethour.starterkit.kit.resolveTheme
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * A kit server in memory, answering the kit API (contract/kit-api.md 1.1) for one theme and use case at a time, the way
 * a demo-mode kit would: sample sessions, a booking, the host overview, products and orders.
 */
class FakeKitServer(private val catalog: Catalog) : HttpTransport {
    @Volatile var theme: String = "clinic"
    @Volatile var useCase: String = "telehealth"

    /** The My brand kit the tests use. */
    val brand: JsonObject = buildJsonObject {
        put("name", "Acme Care")
        putJsonObject("colors") { put("primary", "#7c3aed"); put("primary_hover", "#6d28d9"); put("dark", "#2e1065"); put("accent", "#f97316") }
        putJsonObject("texts") { put("text1", "Care from Acme, wherever you are") }
    }

    private val start = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS)

    fun themeJson(): JsonObject {
        val t = resolveTheme(catalog, KitConfig(theme = theme, brand = if (theme == "my-brand") brand else null))
        return KitJson.encodeToJsonElement(t) as JsonObject
    }

    fun appName(): String = if (theme == "my-brand") "Acme Care" else resolveTheme(catalog, KitConfig(theme = theme)).name

    private val u get() = catalog.useCases.getValue(useCase)
    private val paid get() = u.payment?.mode == "booking"
    private val sells get() = u.payment?.mode == "products"

    private fun session(id: String = "s_1", status: String = "scheduled") = buildJsonObject {
        put("id", id); put("title", "${u.session.noun.replaceFirstChar { it.uppercase() }} with ${u.hostLabel}"); put("kind", "slot")
        put("startsAt", start.toString()); put("durationMin", u.session.durationMin); put("capacity", u.session.capacity)
        put("seatsLeft", u.session.capacity); put("status", status); put("hasMeeting", true)
    }

    private fun booking(id: String = "b_1", status: String = "booked") = buildJsonObject {
        put("id", id); put("sessionId", "s_1"); put("name", "Jordan Reyes"); put("email", "jordan@example.com"); put("notes", "")
        put("status", status); put("paymentStatus", if (paid) "unpaid" else "none")
        if (paid) { put("amount", u.payment!!.price); put("currency", u.payment!!.currency) }
        put("createdAt", start.toString()); put("updatedAt", start.toString())
    }

    private fun order() = buildJsonObject {
        val p = KitJson.encodeToJsonElement(u.products.firstOrNull() ?: return@buildJsonObject) as JsonObject
        put("id", "o_1"); put("productId", p["id"]!!); put("productName", p["name"]!!); put("quantity", 2)
        put("amount", 6400); put("currency", "USD"); put("buyerName", "Sam Lee"); put("buyerEmail", "sam@example.com")
        put("status", "paid"); put("createdAt", start.toString())
    }

    fun answer(path: String): JsonObject = when (path) {
        "/api/kit/config" -> buildJsonObject {
            put("mode", "demo"); put("appName", appName()); put("theme", themeJson())
            put("useCase", KitJson.encodeToJsonElement(u)); put("hostCodeHint", "demo")
            putJsonObject("conference") { put("domain", "meethour.io") }
            if (u.payment != null) putJsonObject("payments") {
                put("provider", "test"); put("mode", u.payment!!.mode); put("price", u.payment!!.price)
                put("currency", u.payment!!.currency); put("label", u.payment!!.label)
            }
        }
        "/api/kit/slots" -> buildJsonObject {
            put("date", start.toString().take(10)); put("timezone", "UTC")
            putJsonArray("slots") {
                for (h in 0 until 4) add(buildJsonObject { put("startsAt", start.plus(h.toLong(), ChronoUnit.HOURS).toString()); put("available", h != 1) })
            }
        }
        "/api/kit/sessions" -> buildJsonObject { put("sessions", buildJsonArray { add(session()); add(session("s_2", "live")) }) }
        "/api/kit/bookings/b_1" -> buildJsonObject { put("booking", booking()); put("session", session()) }
        "/api/kit/products" -> buildJsonObject {
            put("products", JsonArray(u.products.map { p ->
                buildJsonObject { put("id", p.id); put("name", p.name); put("description", p.description); put("price", p.price); put("currency", p.currency); put("imageUrl", "") }
            }))
        }
        "/api/kit/orders/o_1" -> buildJsonObject { put("order", order()) }
        "/api/kit/host/login" -> buildJsonObject { put("ok", true) }
        "/api/kit/host/overview" -> buildJsonObject {
            put("waiting", buildJsonArray { if (u.admit) add(buildJsonObject { put("booking", booking("b_2", "waiting")); put("session", session()) }) })
            put("upcoming", buildJsonArray { add(buildJsonObject { put("session", session()); put("bookings", buildJsonArray { add(booking()) }) }) })
            put("events", buildJsonArray {
                add(buildJsonObject { put("id", "e_1"); put("type", "test"); put("meetingId", "MHR1"); put("receivedAt", start.toString()); put("verified", true) })
            })
            put("orders", if (sells) buildJsonArray { add(order()) } else JsonArray(emptyList()))
            put("mode", "demo")
        }
        "/api/kit/host/conference" -> buildJsonObject {
            val preset = u.conference ?: JsonObject(emptyMap())
            putJsonObject("settings") {
                put("toolbar", preset["toolbar"] ?: JsonArray(emptyList())); put("ui", preset["ui"] ?: JsonObject(emptyMap()))
                put("config", preset["config"] ?: JsonObject(emptyMap())); put("meetingOptions", preset["meeting_options"] ?: JsonArray(emptyList()))
                put("themeColors", true); put("configSource", "kit")
            }
            put("toolbar", KitJson.encodeToJsonElement(catalog.conference.toolbar)); put("configOptions", KitJson.encodeToJsonElement(catalog.conference.configOptions))
            put("mode", "demo")
        }
        "/api/kit/host/contacts" -> buildJsonObject {
            put("contacts", buildJsonArray { add(buildJsonObject { put("id", "c_1"); put("name", "Sam Lee"); put("email", "sam@example.com") }) })
        }
        "/api/kit/host/recordings" -> buildJsonObject { put("recordings", JsonArray(emptyList())) }
        else -> JsonObject(mapOf("error" to JsonPrimitive("not_found")))
    }

    override fun send(request: HttpRequest): HttpResponse {
        val path = request.url.substringAfter("://").substringAfter('/').let { "/$it" }.substringBefore('?')
        val body = answer(path)
        return HttpResponse(if (body["error"] != null) 404 else 200, body.toString())
    }
}
