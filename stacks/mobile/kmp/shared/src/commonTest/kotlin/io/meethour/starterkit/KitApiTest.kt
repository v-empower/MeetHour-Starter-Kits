package io.meethour.starterkit

import io.ktor.client.engine.mock.MockEngine
import io.meethour.starterkit.api.KitApi
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.encodeUriComponent
import io.meethour.starterkit.api.isDemoUnavailable
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.api.isUnreachable
import io.meethour.starterkit.api.kitHttpClient
import io.meethour.starterkit.api.normaliseBase
import io.meethour.starterkit.api.resolveApiBase
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun body(c: Call) = Json.parseToJsonElement(c.body!!).jsonObject

class KitApiTest {
    private fun api(server: TableServer, base: String = "http://localhost:3000") = KitApi(base, kitHttpClient(server.engine))

    @Test
    fun sendsTheBookingTokenToGuestEndpointsAndJsonBodiesToPosts() = runTest {
        val http = TableServer(mapOf(
            "/api/kit/bookings" to (201 to """{"booking":{"id":"b_1"},"session":{"id":"s_1"},"guestToken":"tok"}"""),
            "/api/kit/bookings/b_1" to (200 to """{"booking":{"id":"b_1","status":"booked"},"session":{"id":"s_1"}}"""),
            "/api/kit/bookings/b_1/checkin" to (200 to """{"booking":{"id":"b_1","status":"waiting"}}"""),
        ))
        val api = api(http)
        val booked = api.book("Jordan Reyes", "jordan@example.com", startsAt = "2026-12-30T10:00:00.000Z")
        assertEquals("tok", booked.guestToken)
        assertEquals("POST", http.calls[0].method)
        assertEquals(
            buildJsonObject { put("name", "Jordan Reyes"); put("email", "jordan@example.com"); put("notes", ""); put("startsAt", "2026-12-30T10:00:00.000Z") },
            body(http.calls[0]),
        )
        assertEquals("application/json", http.calls[0].headers["Content-Type"])
        assertNull(http.calls[0].headers["X-Booking-Token"])

        val got = api.booking("b_1", "tok")
        assertEquals("booked", got.booking.status)
        assertEquals("none", got.booking.paymentStatus)
        assertEquals("http://localhost:3000/api/kit/bookings/b_1", http.calls[1].url)
        assertEquals("GET", http.calls[1].method)
        assertNull(http.calls[1].body)
        assertEquals("tok", http.calls[1].headers["X-Booking-Token"])
        assertEquals("application/json", http.calls[1].headers["Accept"])
        assertNull(http.calls[1].headers["X-Host-Code"])

        assertEquals("waiting", api.checkin("b_1", "tok").status)
        assertEquals("tok", http.calls[2].headers["X-Booking-Token"])
        assertEquals("{}", http.calls[2].body)
    }

    @Test
    fun booksSessionsAndQueuesWithTheRightFields() = runTest {
        val http = TableServer(mapOf("/api/kit/bookings" to (201 to """{"booking":{"id":"b_2"},"session":{"id":"s_3"},"guestToken":"t2"}""")))
        val api = api(http)
        api.book("Ana", "ana@example.com", notes = "Hi", sessionId = "s_3")
        assertEquals(buildJsonObject { put("name", "Ana"); put("email", "ana@example.com"); put("notes", "Hi"); put("sessionId", "s_3") }, body(http.calls[0]))
        api.book("Ana", "")
        assertEquals(buildJsonObject { put("name", "Ana"); put("email", ""); put("notes", "") }, body(http.calls[1]))
    }

    @Test
    fun readsSlotsSessionsConfigAndHealth() = runTest {
        val http = TableServer(mapOf(
            "/api/kit/slots" to (200 to """{"date":"2026-12-30","timezone":"Europe/London","slots":[{"startsAt":"2026-12-30T09:00:00Z","available":true},{"startsAt":"2026-12-30T09:30:00Z","available":false}]}"""),
            "/api/kit/sessions" to (200 to """{"sessions":[{"id":"s_1","title":"Yoga","kind":"group","startsAt":"2026-12-31T10:00:00Z","durationMin":45,"capacity":12,"seatsLeft":3,"status":"live","hasMeeting":true}]}"""),
            "/api/kit/config" to (200 to """{"mode":"live","appName":"Clinic","theme":{},"useCase":{},"brand":null,"conference":{"domain":"meethour.io"},"hostCodeHint":null,"payments":{"provider":"stripe","mode":"booking","price":2500,"currency":"USD","label":"Seat"}}"""),
            "/api/kit/health" to (200 to """{"ok":true,"mode":"demo","theme":"clinic","useCase":"telehealth","version":"1.1"}"""),
        ))
        val api = api(http)
        val slots = api.slots("2026-12-30")
        assertEquals("http://localhost:3000/api/kit/slots?date=2026-12-30", http.calls[0].url)
        assertEquals("Europe/London", slots.timezone)
        assertEquals(listOf(true, false), slots.slots.map { it.available })
        val s = api.sessions().single()
        assertEquals(3, s.seatsLeft)
        assertEquals("live", s.status)
        val config = api.config()
        assertEquals("live", config.mode)
        assertEquals("stripe", config.payments?.provider)
        assertEquals(2500L, config.payments?.price)
        assertNull(config.hostCodeHint)
        assertEquals(JsonPrimitive(true), api.health()["ok"])
    }

    @Test
    fun sendsTheHostCodeToHostEndpoints() = runTest {
        val http = TableServer(mapOf(
            "/api/kit/host/login" to (200 to """{"ok":true}"""),
            "/api/kit/host/overview" to (200 to """{"waiting":[],"upcoming":[],"events":[],"mode":"demo"}"""),
            "/api/kit/host/bookings/b_9/admit" to (200 to """{"booking":{"id":"b_9","status":"admitted"}}"""),
            "/api/kit/host/conference" to (200 to """{"settings":{"toolbar":["chat"]}}"""),
            "/api/kit/host/conference/reset" to (200 to """{"settings":{"toolbar":["camera"]}}"""),
            "/api/kit/host/sessions/s_1/join" to (200 to """{"join":{"meetingId":"MHR1","role":"host","domain":"meethour.io"}}"""),
            "/api/kit/host/sessions" to (201 to """{"session":{"id":"s_5","title":"Yoga","kind":"group"}}"""),
            "/api/kit/host/contacts" to (200 to """{"contacts":[{"id":42,"name":"Sam","email":"sam@example.com"}]}"""),
            "/api/kit/host/recordings" to (200 to """{"recordings":[{"name":"Call","date":"2026-12-30","duration":95,"meetingId":"MHR1"}]}"""),
            "/api/kit/host/webhook-test" to (200 to """{"event":{"id":"e_1","type":"test","verified":true}}"""),
        ))
        val api = api(http, "http://10.0.2.2:3000/")
        assertEquals(JsonPrimitive(true), api.host.login("demo")["ok"])
        assertEquals(buildJsonObject { put("code", "demo") }, body(http.calls[0]))
        assertNull(http.calls[0].headers["X-Host-Code"])
        val overview = api.host.overview("demo")
        assertTrue(overview.orders.isEmpty())
        assertEquals("http://10.0.2.2:3000/api/kit/host/overview", http.calls[1].url)
        assertEquals("demo", http.calls[1].headers["X-Host-Code"])
        assertEquals("admitted", api.host.admit("demo", "b_9").status)
        assertEquals("POST", http.calls[2].method)
        assertEquals("demo", http.calls[2].headers["X-Host-Code"])
        api.host.saveConference("demo", buildJsonObject { put("toolbar", JsonArray(listOf(JsonPrimitive("chat")))); put("themeColors", false) })
        assertEquals("""{"toolbar":["chat"],"themeColors":false}""", http.calls[3].body)
        assertEquals(listOf("camera"), api.host.resetConference("demo").toolbar)
        assertEquals("host", api.host.join("demo", "s_1", "Clinician").role)
        assertEquals(buildJsonObject { put("name", "Clinician") }, body(http.calls[5]))
        assertEquals("s_5", api.host.createSession("demo", "Yoga", "2026-12-31T10:00:00Z", 45, 12).id)
        assertEquals(buildJsonObject { put("title", "Yoga"); put("startsAt", "2026-12-31T10:00:00Z"); put("durationMin", 45); put("capacity", 12) }, body(http.calls[6]))
        assertEquals("42", api.host.contacts("demo").single().id)
        assertEquals("95", api.host.recordings("demo").single().duration)
        assertEquals("test", api.host.webhookTest("demo").type)
        assertTrue(http.calls.drop(1).all { it.headers["X-Host-Code"] == "demo" })
    }

    @Test
    fun paysBookingsAndOrdersProductsWithTheirTokens() = runTest {
        val http = TableServer(mapOf(
            "/api/kit/bookings/b_1/pay" to (200 to """{"booking":{"id":"b_1","paymentStatus":"unpaid","amount":2500,"currency":"USD"},"checkoutUrl":"https://checkout.stripe.com/c/pay/cs_test_1"}"""),
            "/api/kit/bookings/b_2/pay" to (200 to """{"booking":{"id":"b_2","paymentStatus":"paid","amount":2500,"currency":"USD"}}"""),
            "/api/kit/products" to (200 to """{"products":[{"id":"p_1","name":"Linen apron","description":"Stone washed","price":3200,"currency":"USD","imageUrl":""}]}"""),
            "/api/kit/orders" to (201 to """{"order":{"id":"o_1","productId":"p_1","productName":"Linen apron","quantity":2,"amount":6400,"currency":"USD","status":"paid"},"orderToken":"ot"}"""),
            "/api/kit/orders/o_1" to (200 to """{"order":{"id":"o_1","status":"paid","amount":6400}}"""),
        ))
        val api = api(http)
        val stripe = api.pay("b_1", "tok", returnUrl = "http://localhost:3000/visit/b_1/waiting")
        assertEquals("https://checkout.stripe.com/c/pay/cs_test_1", stripe.checkoutUrl)
        assertEquals("tok", http.calls[0].headers["X-Booking-Token"])
        assertEquals(buildJsonObject { put("returnUrl", "http://localhost:3000/visit/b_1/waiting") }, body(http.calls[0]))
        val test = api.pay("b_2", "tok2")
        assertNull(test.checkoutUrl)
        assertEquals("paid", test.booking.paymentStatus)
        assertEquals("{}", http.calls[1].body)

        val p = api.products().single()
        assertEquals(3200L, p.price)
        val order = api.order("p_1", 2, "Sam Lee", "sam@example.com")
        assertEquals("ot", order.orderToken)
        assertEquals(6400L, order.order.amount)
        assertEquals(buildJsonObject { put("productId", "p_1"); put("quantity", 2); put("name", "Sam Lee"); put("email", "sam@example.com") }, body(http.calls[3]))
        assertEquals("paid", api.getOrder("o_1", "ot").status)
        assertEquals("ot", http.calls[4].headers["X-Order-Token"])
        assertNull(http.calls[4].headers["X-Booking-Token"])
    }

    @Test
    fun observesSilentlyAndJoinsWithTheJoinAnswer() = runTest {
        val http = TableServer(mapOf(
            "/api/kit/host/sessions/s_1/observe" to (200 to """{"join":{"domain":"meethour.io","meetingId":"MHR1","jwt":"j","passcode":"p","displayName":"Lee (observer)","role":"observer","demo":true,"observerVisible":true,"conference":{"toolbar":["hangup","tileview"],"config":{},"featureFlags":{}}}}"""),
            "/api/kit/host/sessions/s_2/observe" to (404 to """{"error":"not_found","message":"This kit has no silent observer."}"""),
            "/api/kit/bookings/b_1/join" to (200 to """{"join":{"domain":"meethour.io","meetingId":"MHR1","jwt":"eyJ","passcode":"k3Q9","displayName":"Jordan","role":"guest","joinUrl":"https://meethour.io/MHR1?pcode=k3Q9&mt=eyJ"}}"""),
        ))
        val api = api(http)
        val obs = api.host.observe("demo", "s_1", "Lee")
        assertEquals("observer", obs.role)
        assertTrue(obs.observerVisible)
        assertEquals(listOf("hangup", "tileview"), obs.conference?.toolbar)
        assertEquals("demo", http.calls[0].headers["X-Host-Code"])
        assertEquals("not_found", assertFailsWith<KitApiError> { api.host.observe("demo", "s_2") }.code)
        val join = api.join("b_1", "tok")
        assertEquals("https://meethour.io/MHR1?pcode=k3Q9&mt=eyJ", join.joinUrl)
        assertEquals("tok", http.calls[2].headers["X-Booking-Token"])
    }

    @Test
    fun refusesAJoinAnswerWithoutAConference() = runTest {
        val http = TableServer(mapOf("/api/kit/bookings/b_1/join" to (200 to """{"join":{"meetingId":"MHR1","domain":""}}""")))
        assertEquals("bad_response", assertFailsWith<KitApiError> { api(http).join("b_1", "t") }.code)
    }

    @Test
    fun encodesPathAndQueryParts() = runTest {
        val http = TableServer(mapOf("/api/kit/slots" to (200 to """{"date":"2026-12-30","timezone":"UTC","slots":[]}""")))
        val api = api(http)
        api.slots("2026-12-30")
        assertFailsWith<KitApiError> { api.booking("b/../x", "t") }
        assertEquals("http://localhost:3000/api/kit/bookings/b%2F..%2Fx", http.calls[1].url)
        assertEquals("a%20b%26c%3D%C3%A9", encodeUriComponent("a b&c=é"))
    }

    @Test
    fun mapsApiErrorsToTheirCodesWithTheExtraFields() = runTest {
        val http = TableServer(mapOf(
            "/api/kit/bookings/b_1/join" to (409 to """{"error":"too_early","message":"It is too early to join.","startsAt":"2026-12-30T10:00:00Z"}"""),
            "/api/kit/bookings/b_4/join" to (409 to """{"error":"not_admitted","message":"Please wait to be let in."}"""),
            "/api/kit/bookings/b_2/join" to (503 to """{"error":"demo_unavailable","message":"Demo meetings are switched off.","code":null}"""),
            "/api/kit/bookings/b_3/join" to (402 to """{"error":"payment_required","message":"Please pay to join."}"""),
            "/api/kit/bookings" to (409 to """{"error":"full","message":"This class is full."}"""),
            "/api/kit/host/sessions/s_1/join" to (402 to """{"error":"plan_required","plan":"webinar","message":"This needs the Meet Hour Webinar plan."}"""),
            "/api/kit/host/overview" to (401 to """{"error":"host_auth","message":"Sign in with the host code."}"""),
            "/api/kit/orders" to (404 to """{"error":"not_found","message":"No such product."}"""),
            "/api/kit/bookings/b_5" to (500 to "Internal Server Error"),
        ))
        val api = api(http)
        val early = assertFailsWith<KitApiError> { api.join("b_1", "t") }
        assertEquals("too_early", early.code)
        assertEquals(409, early.status)
        assertEquals("2026-12-30T10:00:00Z", early.field("startsAt"))
        assertEquals("http://localhost:3000/api/kit/bookings/b_1/join", early.url)
        assertEquals("not_admitted", assertFailsWith<KitApiError> { api.join("b_4", "t") }.code)

        val demo = assertFailsWith<KitApiError> { api.join("b_2", "t") }
        assertTrue(demo.isDemoUnavailable)
        assertEquals("Demo meetings are switched off.", demo.message)

        val pay = assertFailsWith<KitApiError> { api.join("b_3", "t") }
        assertEquals("payment_required", pay.code)
        assertEquals(402, pay.status)
        assertEquals("full", assertFailsWith<KitApiError> { api.book("A", "a@example.com", sessionId = "s_1") }.code)
        val plan = assertFailsWith<KitApiError> { api.host.join("demo", "s_1") }
        assertEquals("plan_required", plan.code)
        assertEquals("webinar", plan.field("plan"))

        val auth = assertFailsWith<KitApiError> { api.host.overview("wrong") }
        assertTrue(auth.isHostAuth)
        assertEquals(401, auth.status)
        assertFalse(auth.isUnreachable)
        assertEquals("not_found", assertFailsWith<KitApiError> { api.order("p_9", 1, "A", "a@example.com") }.code)
        val broken = assertFailsWith<KitApiError> { api.booking("b_5", "t") }
        assertEquals("http_500", broken.code)
        assertEquals("The kit server answered 500.", broken.message)
    }

    @Test
    fun reportsAnUnreachableServerWithTheUrlItTried() = runTest {
        val api = api(TableServer(mapOf("/api/kit/config" to IOException("Connection refused"))))
        val e = assertFailsWith<KitApiError> { api.config() }
        assertEquals("network", e.code)
        assertEquals(0, e.status)
        assertTrue(e.isUnreachable)
        assertEquals("http://localhost:3000/api/kit/config", e.url)
        assertEquals("Can't reach the kit server at http://localhost:3000.", e.message)
    }

    @Test
    fun reportsATimeout() = runTest {
        val slow = MockEngine { delay(5_000); json(200, "{}") }
        val api = KitApi("http://localhost:3000", kitHttpClient(slow, timeoutMs = 50))
        val e = assertFailsWith<KitApiError> { api.health() }
        assertEquals("timeout", e.code)
        assertTrue(e.isUnreachable)
    }

    @Test
    fun saysWhenTheAnswerIsNotJson() = runTest {
        val http = TableServer(mapOf("/api/kit/config" to (200 to "<html>Not the kit</html>"), "/api/kit/sessions" to (200 to """{"sessions":"nope"}""")))
        val api = api(http)
        assertEquals("bad_response", assertFailsWith<KitApiError> { api.config() }.code)
        assertEquals("bad_response", assertFailsWith<KitApiError> { api.sessions() }.code)
    }

    @Test
    fun findsTheKitServer() {
        assertEquals("http://10.0.2.2:3000", resolveApiBase(null, null, "10.0.2.2"))
        assertEquals("http://localhost:3930", resolveApiBase("", 3930, "localhost"))
        assertEquals("http://10.0.2.2:8000", resolveApiBase(null, 8000, "10.0.2.2"))
        assertEquals("http://192.168.1.20:3000", resolveApiBase("192.168.1.20:3000/", 8000, "localhost"))
        assertEquals("https://kit.example.com", resolveApiBase("https://kit.example.com/", null, "localhost"))
        assertEquals("http://x", normaliseBase(" http://x/ "))
        assertEquals("", normaliseBase("  "))
    }
}
