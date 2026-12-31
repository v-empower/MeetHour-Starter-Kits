package io.meethour.starterkit

import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf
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
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours

/** What the client sent: method, path (with query), headers we care about, body. */
data class Call(val method: String, val url: String, val path: String, val headers: Map<String, String>, val body: String?)

fun HttpRequestData.toCall(): Call {
    val text = (body as? TextContent)?.text
    val names = listOf("X-Booking-Token", "X-Order-Token", "X-Host-Code", "Accept", "Content-Type")
    val h = names.mapNotNull { n -> (headers[n] ?: if (n == "Content-Type") (body as? TextContent)?.contentType?.toString() else null)?.let { n to it } }.toMap()
    return Call(method.value, url.toString(), url.encodedPath + (url.encodedQuery.takeIf { it.isNotEmpty() }?.let { "?$it" } ?: ""), h, text)
}

/** A MockEngine answering from a table: path (without query) → status and body, or an exception to throw. */
class TableServer(private val answers: Map<String, Any>) {
    val calls = mutableListOf<Call>()
    val engine = MockEngine { request ->
        val call = request.toCall()
        calls += call
        when (val answer = answers[request.url.encodedPath]) {
            null -> json(404, """{"error":"not_found","message":"No such kit API route."}""")
            is Throwable -> throw answer
            is Pair<*, *> -> json(answer.first as Int, answer.second as String)
            else -> error("bad answer")
        }
    }
}

fun MockRequestHandleScope.json(status: Int, body: String): HttpResponseData =
    respond(body, HttpStatusCode.fromValue(status), headersOf(HttpHeaders.ContentType, "application/json"))

/**
 * A kit server in memory, answering the kit API (contract/kit-api.md 1.1) for one theme and use case at a time, the way
 * a demo-mode kit would: sample sessions, a booking, the host overview, products and orders.
 */
class FakeKitServer(private val catalog: Catalog) {
    var theme: String = "clinic"
    var useCase: String = "telehealth"
    var mode: String = "demo"
    val calls = mutableListOf<Call>()
    /** Bookings paid during the test (test payments: paid at once). */
    val paid = mutableSetOf<String>()

    private val start = Clock.System.now().plus(1.days)

    fun themeJson(): JsonObject {
        val t = resolveTheme(catalog, KitConfig(theme = theme, brand = if (theme == "my-brand") TestKit.brand else null))
        return KitJson.encodeToJsonElement(t) as JsonObject
    }

    fun appName(): String = if (theme == "my-brand") "Acme Care" else resolveTheme(catalog, KitConfig(theme = theme)).name

    private val u get() = catalog.useCases.getValue(useCase)
    private val paidUseCase get() = u.payment?.mode == "booking"
    private val sells get() = u.payment?.mode == "products"

    private fun session(id: String = "s_1", status: String = "scheduled") = buildJsonObject {
        put("id", id); put("title", "${u.session.noun.replaceFirstChar { it.uppercase() }} with ${u.hostLabel}"); put("kind", "slot")
        put("startsAt", start.toString()); put("durationMin", u.session.durationMin); put("capacity", u.session.capacity)
        put("seatsLeft", u.session.capacity); put("status", status); put("hasMeeting", true)
    }

    private fun booking(id: String = "b_1", status: String = "booked", paymentStatus: String? = null) = buildJsonObject {
        put("id", id); put("sessionId", "s_1"); put("name", "Jordan Reyes"); put("email", "jordan@example.com"); put("notes", "")
        put("status", status); put("paymentStatus", paymentStatus ?: if (!paidUseCase) "none" else if (id in paid) "paid" else "unpaid")
        if (paidUseCase) { put("amount", u.payment!!.price); put("currency", u.payment!!.currency) }
        put("createdAt", start.toString()); put("updatedAt", start.toString())
    }

    private fun order(status: String = "paid") = buildJsonObject {
        val p = u.products.firstOrNull() ?: return@buildJsonObject
        put("id", "o_1"); put("productId", p.id); put("productName", p.name); put("quantity", 2)
        put("amount", p.price * 2); put("currency", p.currency); put("buyerName", "Sam Lee"); put("buyerEmail", "sam@example.com")
        put("status", status); put("createdAt", start.toString())
    }

    private fun join(role: String, name: String) = buildJsonObject {
        putJsonObject("join") {
            put("domain", "meethour.io"); put("meetingId", "MHR261231001"); put("jwt", "eyJ.test.sig"); put("passcode", "k3Q9xT2mPa")
            put("displayName", name); put("role", role); put("demo", mode == "demo"); put("expiresAt", start.plus(10.hours).toString())
            putJsonObject("conference") {
                put("toolbar", u.conference?.get("toolbar") ?: JsonArray(emptyList()))
                put("config", u.conference?.get("config") ?: JsonObject(emptyMap()))
                putJsonObject("featureFlags") { put("recording.enabled", false); put("invite.enabled", false); put("chat.enabled", true) }
            }
            if (role == "observer") put("observerVisible", mode == "demo")
        }
    }

    fun answer(method: String, path: String): Pair<Int, JsonObject> {
        val ok = { body: JsonObject -> 200 to body }
        return when (path) {
            "/api/kit/health" -> ok(buildJsonObject { put("ok", true); put("mode", mode); put("theme", theme); put("useCase", useCase); put("version", "1.1") })
            "/api/kit/config" -> ok(buildJsonObject {
                put("mode", mode); put("appName", appName()); put("theme", themeJson())
                put("useCase", KitJson.encodeToJsonElement(u)); put("hostCodeHint", if (mode == "demo") JsonPrimitive("demo") else JsonPrimitive(null as String?))
                putJsonObject("conference") { put("domain", "meethour.io") }
                if (u.payment != null) putJsonObject("payments") {
                    put("provider", "test"); put("mode", u.payment!!.mode); put("price", u.payment!!.price)
                    put("currency", u.payment!!.currency); put("label", u.payment!!.label)
                }
            })
            "/api/kit/slots" -> ok(buildJsonObject {
                put("date", start.toString().take(10)); put("timezone", "UTC")
                putJsonArray("slots") { for (h in 0 until 4) add(buildJsonObject { put("startsAt", start.plus(h.hours).toString()); put("available", h != 1) }) }
            })
            "/api/kit/sessions" -> ok(buildJsonObject { put("sessions", buildJsonArray { add(session()); add(session("s_2", "live")) }) })
            "/api/kit/bookings" -> 201 to buildJsonObject { put("booking", booking(status = if (u.flow == "queue") "waiting" else "booked")); put("session", session()); put("guestToken", "guest-token-1") }
            "/api/kit/bookings/b_1" -> ok(buildJsonObject { put("booking", booking()); put("session", session()) })
            "/api/kit/bookings/b_1/checkin" -> ok(buildJsonObject { put("booking", booking(status = "waiting")) })
            "/api/kit/bookings/b_1/join" -> if (paidUseCase && "b_1" !in paid) 402 to buildJsonObject { put("error", "payment_required"); put("message", "Please pay to join.") }
                else if (u.admit) 409 to buildJsonObject { put("error", "not_admitted"); put("message", "Please wait to be let in.") }
                else ok(join("guest", "Jordan Reyes"))
            "/api/kit/bookings/b_1/pay" -> { paid += "b_1"; ok(buildJsonObject { put("booking", booking()) }) }
            "/api/kit/products" -> ok(buildJsonObject {
                put("products", JsonArray(u.products.map { p ->
                    buildJsonObject { put("id", p.id); put("name", p.name); put("description", p.description); put("price", p.price); put("currency", p.currency); put("imageUrl", "") }
                }))
            })
            "/api/kit/orders" -> 201 to buildJsonObject { put("order", order()); put("orderToken", "order-token-1") }
            "/api/kit/orders/o_1" -> ok(buildJsonObject { put("order", order()) })
            "/api/kit/host/login" -> ok(buildJsonObject { put("ok", true) })
            "/api/kit/host/overview" -> ok(buildJsonObject {
                put("waiting", buildJsonArray { if (u.admit) add(buildJsonObject { put("booking", booking("b_2", "waiting")); put("session", session()) }) })
                put("upcoming", buildJsonArray { add(buildJsonObject { put("session", session()); put("bookings", buildJsonArray { add(booking()) }) }) })
                put("events", buildJsonArray { add(buildJsonObject { put("id", "e_1"); put("type", "test"); put("meetingId", "MHR1"); put("receivedAt", start.toString()); put("verified", true) }) })
                put("orders", if (sells) buildJsonArray { add(order()) } else JsonArray(emptyList()))
                put("mode", mode)
            })
            "/api/kit/host/bookings/b_2/admit" -> ok(buildJsonObject { put("booking", booking("b_2", "admitted")) })
            "/api/kit/host/sessions/s_1/join" -> ok(join("host", u.hostLabel))
            "/api/kit/host/sessions/s_1/observe" -> if (u.observer) ok(join("observer", "Supervisor (observer)"))
                else 404 to buildJsonObject { put("error", "not_found"); put("message", "This kit has no silent observer.") }
            "/api/kit/host/contacts" -> ok(buildJsonObject { put("contacts", buildJsonArray { add(buildJsonObject { put("id", 7); put("name", "Sam Lee"); put("email", "sam@example.com") }) }) })
            "/api/kit/host/recordings" -> ok(buildJsonObject { put("recordings", JsonArray(emptyList())) })
            "/api/kit/host/webhook-test" -> ok(buildJsonObject { putJsonObject("event") { put("id", "e_2"); put("type", "test"); put("verified", true) } })
            else -> 404 to buildJsonObject { put("error", "not_found"); put("message", "No such kit API route: $method $path") }
        }
    }

    val engine = MockEngine { request ->
        val call = request.toCall()
        calls += call
        val (status, body) = answer(call.method, request.url.encodedPath)
        json(status, body.toString())
    }
}
