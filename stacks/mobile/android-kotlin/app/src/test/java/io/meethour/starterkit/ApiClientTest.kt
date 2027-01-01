package io.meethour.starterkit

import io.meethour.starterkit.api.HttpRequest
import io.meethour.starterkit.api.HttpResponse
import io.meethour.starterkit.api.HttpTransport
import io.meethour.starterkit.api.KitApi
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isDemoUnavailable
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.api.isUnreachable
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException

/** An HTTP layer that answers from a table (path → status and body, or an exception) and records what it was asked. */
class FakeTransport(private val answers: Map<String, Any>) : HttpTransport {
    val calls = mutableListOf<HttpRequest>()
    override fun send(request: HttpRequest): HttpResponse {
        calls += request
        val path = request.url.substringAfter("://").substringAfter('/').let { "/$it" }.substringBefore('?')
        return when (val answer = answers[path]) {
            null -> HttpResponse(404, """{"error":"not_found","message":"No such kit API route."}""")
            is IOException -> throw answer
            is Pair<*, *> -> HttpResponse(answer.first as Int, answer.second as String)
            else -> error("bad answer")
        }
    }
}

private fun <T> call(block: suspend () -> T): T = runBlocking { block() }
private fun failure(block: suspend () -> Any?): KitApiError = try {
    runBlocking { block() }
    fail("expected a KitApiError")
    throw AssertionError()
} catch (e: KitApiError) {
    e
}
private fun body(r: HttpRequest) = Json.parseToJsonElement(r.body!!).jsonObject

class ApiClientTest {
    @Test
    fun sendsTheBookingTokenToGuestEndpointsAndJsonBodiesToPosts() {
        val http = FakeTransport(mapOf(
            "/api/kit/bookings" to (201 to """{"booking":{"id":"b_1"},"session":{"id":"s_1"},"guestToken":"tok"}"""),
            "/api/kit/bookings/b_1" to (200 to """{"booking":{"id":"b_1","status":"booked"},"session":{"id":"s_1"}}"""),
            "/api/kit/bookings/b_1/checkin" to (200 to """{"booking":{"id":"b_1","status":"waiting"}}"""),
        ))
        val api = KitApi("http://localhost:3000", http)
        val booked = call { api.book("Jordan Reyes", "jordan@example.com", startsAt = "2026-12-30T10:00:00.000Z") }
        assertEquals("tok", booked.guestToken)
        assertEquals("POST", http.calls[0].method)
        assertEquals(
            buildJsonObject { put("name", "Jordan Reyes"); put("email", "jordan@example.com"); put("notes", ""); put("startsAt", "2026-12-30T10:00:00.000Z") },
            body(http.calls[0]),
        )
        assertEquals("application/json", http.calls[0].headers["Content-Type"])
        assertNull(http.calls[0].headers["X-Booking-Token"])

        val got = call { api.booking("b_1", "tok") }
        assertEquals("booked", got.booking.status)
        assertEquals("none", got.booking.paymentStatus)
        assertEquals("http://localhost:3000/api/kit/bookings/b_1", http.calls[1].url)
        assertEquals("GET", http.calls[1].method)
        assertNull(http.calls[1].body)
        assertEquals("tok", http.calls[1].headers["X-Booking-Token"])
        assertNull(http.calls[1].headers["X-Host-Code"])

        assertEquals("waiting", call { api.checkin("b_1", "tok") }.status)
        assertEquals("tok", http.calls[2].headers["X-Booking-Token"])
        assertEquals("{}", http.calls[2].body)
    }

    @Test
    fun sendsTheHostCodeToHostEndpoints() {
        val http = FakeTransport(mapOf(
            "/api/kit/host/overview" to (200 to """{"waiting":[],"upcoming":[],"events":[],"mode":"demo"}"""),
            "/api/kit/host/bookings/b_9/admit" to (200 to """{"booking":{"id":"b_9","status":"admitted"}}"""),
            "/api/kit/host/conference" to (200 to """{"settings":{"toolbar":["chat"]}}"""),
            "/api/kit/host/sessions/s_1/join" to (200 to """{"join":{"meetingId":"MHR1","role":"host","domain":"meethour.io"}}"""),
        ))
        val api = KitApi("http://10.0.2.2:3000/", http)
        val overview = call { api.host.overview("demo") }
        assertTrue(overview.orders.isEmpty())
        assertEquals("http://10.0.2.2:3000/api/kit/host/overview", http.calls[0].url)
        assertEquals("demo", http.calls[0].headers["X-Host-Code"])
        assertEquals("admitted", call { api.host.admit("demo", "b_9") }.status)
        assertEquals("POST", http.calls[1].method)
        assertEquals("demo", http.calls[1].headers["X-Host-Code"])
        call { api.host.saveConference("demo", buildJsonObject { put("toolbar", JsonArray(listOf(JsonPrimitive("chat")))); put("themeColors", false) }) }
        assertEquals("""{"toolbar":["chat"],"themeColors":false}""", http.calls[2].body)
        assertEquals("host", call { api.host.join("demo", "s_1", "Clinician") }.role)
        assertEquals(buildJsonObject { put("name", "Clinician") }, body(http.calls[3]))
    }

    @Test
    fun encodesPathAndQueryParts() {
        val http = FakeTransport(mapOf("/api/kit/slots" to (200 to """{"date":"2026-12-30","timezone":"UTC","slots":[]}""")))
        val api = KitApi("http://localhost:3000", http)
        call { api.slots("2026-12-30") }
        assertEquals("http://localhost:3000/api/kit/slots?date=2026-12-30", http.calls[0].url)
        failure { api.booking("b/../x", "t") }
        assertEquals("http://localhost:3000/api/kit/bookings/b%2F..%2Fx", http.calls[1].url)
    }

    @Test
    fun mapsApiErrorsToTheirCodesWithTheExtraFields() {
        val http = FakeTransport(mapOf(
            "/api/kit/bookings/b_1/join" to (409 to """{"error":"too_early","message":"It is too early to join.","startsAt":"2026-12-30T10:00:00Z"}"""),
            "/api/kit/bookings/b_2/join" to (503 to """{"error":"demo_unavailable","message":"Demo meetings are switched off.","code":null}"""),
            "/api/kit/bookings/b_3/join" to (402 to """{"error":"payment_required","message":"Please pay to join."}"""),
            "/api/kit/host/sessions/s_1/join" to (402 to """{"error":"plan_required","plan":"webinar","message":"This needs the Meet Hour Webinar plan."}"""),
            "/api/kit/host/overview" to (401 to """{"error":"host_auth","message":"Sign in with the host code."}"""),
        ))
        val api = KitApi("http://localhost:3000", http)
        val early = failure { api.join("b_1", "t") }
        assertEquals("too_early", early.code)
        assertEquals(409, early.status)
        assertEquals("2026-12-30T10:00:00Z", early.field("startsAt"))
        assertEquals("http://localhost:3000/api/kit/bookings/b_1/join", early.url)

        val demo = failure { api.join("b_2", "t") }
        assertTrue(demo.isDemoUnavailable)
        assertEquals("Demo meetings are switched off.", demo.message)

        assertEquals("payment_required", failure { api.join("b_3", "t") }.code)
        val plan = failure { api.host.join("demo", "s_1") }
        assertEquals("plan_required", plan.code)
        assertEquals("webinar", plan.field("plan"))

        val auth = failure { api.host.overview("wrong") }
        assertTrue(auth.isHostAuth)
        assertFalse(auth.isUnreachable)
    }

    @Test
    fun reportsAnUnreachableServerWithTheUrlItTried() {
        val api = KitApi("http://localhost:3000", FakeTransport(mapOf("/api/kit/config" to IOException("Connection refused"))))
        val e = failure { api.config() }
        assertTrue(e.isUnreachable)
        assertEquals("network", e.code)
        assertEquals(0, e.status)
        assertEquals("http://localhost:3000/api/kit/config", e.url)
        assertTrue(e.message!!.contains("http://localhost:3000"))
    }

    @Test
    fun takesTheMeetingDomainFromTheJoinAnswerAndRefusesAnswersWithout() {
        val api = KitApi("http://localhost:3000", FakeTransport(mapOf(
            "/api/kit/bookings/b_1/join" to (200 to """{"join":{"meetingId":"KitTest1","jwt":"j","domain":"meet.example.com","displayName":"Sam"}}"""),
            "/api/kit/bookings/b_2/join" to (200 to """{"join":{"meetingId":"KitTest2","jwt":"j","displayName":"Sam"}}"""),
        )))
        assertEquals("meet.example.com", call { api.join("b_1", "t") }.domain)
        assertEquals("bad_response", failure { api.join("b_2", "t") }.code)
    }

    @Test
    fun timesOutAServerThatNeverAnswers() {
        val api = KitApi("http://localhost:3000", FakeTransport(mapOf("/api/kit/health" to SocketTimeoutException("read timed out"))))
        val e = failure { api.health() }
        assertEquals("timeout", e.code)
        assertTrue(e.isUnreachable)
    }

    @Test
    fun explainsAnswersThatAreNotJson() {
        val api = KitApi("http://localhost:3000", FakeTransport(mapOf(
            "/api/kit/health" to (200 to "<html>hello</html>"),
            "/api/kit/config" to (502 to "<html>Bad gateway</html>"),
        )))
        assertEquals("bad_response", failure { api.health() }.code)
        val gateway = failure { api.config() }
        assertEquals("http_502", gateway.code)
        assertEquals(502, gateway.status)
    }

    @Test
    fun readsTheServerConfigWithPayments() {
        val api = KitApi("http://localhost:3000", FakeTransport(mapOf(
            "/api/kit/config" to (200 to """{"mode":"demo","appName":"Clinic","theme":{"key":"clinic"},"useCase":{"key":"paid-sessions"},"brand":null,
                "conference":{"domain":"meethour.io"},"hostCodeHint":"demo","payments":{"provider":"test","mode":"booking","price":2500,"currency":"USD","label":"Seat"}}"""),
        )))
        val config = call { api.config() }
        assertEquals("demo", config.hostCodeHint)
        assertEquals("test", config.payments!!.provider)
        assertEquals(2500L, config.payments!!.price)
        val none = KitApi("http://x", FakeTransport(mapOf("/api/kit/config" to (200 to """{"mode":"live","payments":null}"""))))
        assertNull(call { none.config() }.payments)
    }

    @Test
    fun paysABookingWithTheBookingToken() {
        val http = FakeTransport(mapOf(
            "/api/kit/bookings/b_1/pay" to (200 to """{"booking":{"id":"b_1","paymentStatus":"unpaid","amount":2500,"currency":"USD"},"checkoutUrl":"https://checkout.stripe.com/c/pay/cs_test_1"}"""),
            "/api/kit/bookings/b_2/pay" to (200 to """{"booking":{"id":"b_2","paymentStatus":"paid","amount":2500,"currency":"USD"}}"""),
        ))
        val api = KitApi("http://localhost:3000", http)
        val stripe = call { api.pay("b_1", "tok") }
        assertEquals("https://checkout.stripe.com/c/pay/cs_test_1", stripe.checkoutUrl)
        assertEquals(2500L, stripe.booking.amount)
        assertEquals("tok", http.calls[0].headers["X-Booking-Token"])
        assertEquals("{}", http.calls[0].body)
        val test = call { api.pay("b_2", "tok", returnUrl = "http://localhost:3000/visit/b_2/waiting") }
        assertNull(test.checkoutUrl)
        assertEquals("paid", test.booking.paymentStatus)
        assertEquals(buildJsonObject { put("returnUrl", "http://localhost:3000/visit/b_2/waiting") }, body(http.calls[1]))
    }

    @Test
    fun ordersProductsAndReadsTheOrderWithItsToken() {
        val http = FakeTransport(mapOf(
            "/api/kit/products" to (200 to """{"products":[{"id":"p_1","name":"Linen apron","description":"Stonewashed","price":3200,"currency":"USD","imageUrl":""}]}"""),
            "/api/kit/orders" to (201 to """{"order":{"id":"o_1","productId":"p_1","productName":"Linen apron","quantity":2,"amount":6400,"currency":"USD","status":"paid"},"orderToken":"otok"}"""),
            "/api/kit/orders/o_1" to (200 to """{"order":{"id":"o_1","status":"paid","paidAt":"2026-12-31T10:00:00Z"}}"""),
        ))
        val api = KitApi("http://localhost:3000", http)
        val products = call { api.products() }
        assertEquals(3200L, products.single().price)
        val placed = call { api.order("p_1", 2, "Jordan Reyes", "jordan@example.com") }
        assertEquals("otok", placed.orderToken)
        assertNull(placed.checkoutUrl)
        assertEquals(6400L, placed.order.amount)
        assertEquals(
            buildJsonObject { put("productId", "p_1"); put("quantity", 2); put("name", "Jordan Reyes"); put("email", "jordan@example.com") },
            body(http.calls[1]),
        )
        assertEquals("paid", call { api.getOrder("o_1", "otok") }.status)
        assertEquals("otok", http.calls[2].headers["X-Order-Token"])
        assertNull(http.calls[2].headers["X-Booking-Token"])
    }

    @Test
    fun observesSilentlyAsTheHost() {
        val http = FakeTransport(mapOf(
            "/api/kit/host/sessions/s_1/observe" to (200 to """{"join":{"meetingId":"MHR1","role":"observer","observerVisible":true,"domain":"meethour.io",
                "conference":{"toolbar":["closedcaptions","filmstrip","fullscreen","hangup","horizontalstrip","stage","stageview","tileview","videoquality"]}}}"""),
            "/api/kit/host/sessions/s_2/observe" to (404 to """{"error":"not_found","message":"This use case has no observer."}"""),
        ))
        val api = KitApi("http://localhost:3000", http)
        val join = call { api.host.observe("demo", "s_1", "Supervisor") }
        assertEquals("observer", join.role)
        assertTrue(join.observerVisible)
        assertEquals("demo", http.calls[0].headers["X-Host-Code"])
        assertEquals(buildJsonObject { put("name", "Supervisor") }, body(http.calls[0]))
        assertEquals(404, failure { api.host.observe("demo", "s_2") }.status)
    }

    @Test
    fun readsOrdersOnTheHostOverviewAndLenientLists() {
        val api = KitApi("http://localhost:3000", FakeTransport(mapOf(
            "/api/kit/host/overview" to (200 to """{"waiting":[],"upcoming":[],"events":[],"orders":[{"id":"o_1","productName":"Linen apron","amount":3200,"status":"unpaid"}],"mode":"live"}"""),
            "/api/kit/host/recordings" to (200 to """{"recordings":[{"name":"Visit","date":"2026-12-30","duration":1830,"meetingId":12345}]}"""),
            "/api/kit/host/contacts" to (200 to """{"contacts":[{"id":42,"name":"Sam Lee","email":"sam@example.com"}]}"""),
        )))
        assertEquals("unpaid", call { api.host.overview("c") }.orders.single().status)
        val recording = call { api.host.recordings("c") }.single()
        assertEquals("1830", recording.duration)
        assertEquals("12345", recording.meetingId)
        assertEquals("42", call { api.host.contacts("c") }.single().id)
    }
}
