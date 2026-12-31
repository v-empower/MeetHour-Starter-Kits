// Kit API client (contract/kit-api.md, 1.1) with Ktor. The app talks to the kit's web backend only: guest calls carry
// the booking's private token (X-Booking-Token), order calls the order's (X-Order-Token), host calls the host code
// (X-Host-Code). Every failure becomes a KitApiError with a code the screens can act on: the API's own `error`
// ("not_admitted", "payment_required", "demo_unavailable", "host_auth" ...), or "network" / "timeout" when the server
// could not be reached at all (with the URL that was tried).
package io.meethour.starterkit.api

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.header
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.content.TextContent
import io.meethour.starterkit.kit.Booking
import io.meethour.starterkit.kit.BookingWithSession
import io.meethour.starterkit.kit.ConferenceAnswer
import io.meethour.starterkit.kit.ConferenceSettings
import io.meethour.starterkit.kit.Contact
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.KitJson
import io.meethour.starterkit.kit.Order
import io.meethour.starterkit.kit.Overview
import io.meethour.starterkit.kit.Product
import io.meethour.starterkit.kit.Recording
import io.meethour.starterkit.kit.ServerConfig
import io.meethour.starterkit.kit.Session
import io.meethour.starterkit.kit.SlotsAnswer
import io.meethour.starterkit.kit.WebhookEvent
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/** A failed kit API call. */
class KitApiError(
    message: String,
    /** The API's error code, "network" (no answer), "timeout", "bad_response" (not JSON) or "http_<status>". */
    val code: String,
    /** HTTP status; 0 when the server was not reached. */
    val status: Int,
    /** The full URL that was requested. */
    val url: String,
    /** The parsed error body (extra fields such as startsAt for "too_early", plan for "plan_required"). */
    val body: JsonObject = JsonObject(emptyMap()),
) : Exception(message) {
    /** A text field of the error body. */
    fun field(name: String): String? = (body[name] as? JsonPrimitive)?.takeIf { it.isString }?.content
}

val Throwable?.isUnreachable: Boolean get() = this is KitApiError && (code == "network" || code == "timeout")
val Throwable?.isDemoUnavailable: Boolean get() = this is KitApiError && code == "demo_unavailable"
val Throwable?.isHostAuth: Boolean get() = this is KitApiError && (code == "host_auth" || status == 401)

/** Normalises a base URL: no trailing slash, http:// added when no scheme is given. */
fun normaliseBase(url: String): String {
    val trimmed = url.trim().trimEnd('/')
    if (trimmed.isEmpty()) return trimmed
    return if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(trimmed)) trimmed else "http://$trimmed"
}

/**
 * The kit API base URL: kit.config.json "apiUrl" (your computer's address for a phone), else the computer running the
 * simulator or emulator ([localHost]: "localhost" on the iOS Simulator, "10.0.2.2" on the Android emulator) on the web
 * stack's port ("apiPort", written by the kit tool: Next.js 3000, Laravel 8000 ...), else 3000.
 */
fun resolveApiBase(explicit: String?, port: Int?, localHost: String): String {
    if (!explicit.isNullOrBlank()) return normaliseBase(explicit)
    val p = if (port != null && port > 0) port else 3000
    return "http://$localHost:$p"
}

/** Like JavaScript's encodeURIComponent. */
fun encodeUriComponent(value: String): String {
    val keep = "-_.!~*'()"
    val hex = "0123456789ABCDEF"
    val out = StringBuilder()
    for (b in value.encodeToByteArray()) {
        val i = b.toInt() and 0xff
        val c = i.toChar()
        if (c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9' || c in keep) out.append(c)
        else out.append('%').append(hex[i shr 4]).append(hex[i and 15])
    }
    return out.toString()
}

/** One HTTP client for the app: timeouts on, every status answered (the client reads error bodies itself). */
fun kitHttpClient(engine: HttpClientEngine? = null, timeoutMs: Long = 15_000): HttpClient {
    val setup: io.ktor.client.HttpClientConfig<*>.() -> Unit = {
        expectSuccess = false
        install(HttpTimeout) {
            requestTimeoutMillis = timeoutMs
            connectTimeoutMillis = timeoutMs
            socketTimeoutMillis = timeoutMs
        }
    }
    return if (engine != null) HttpClient(engine, setup) else HttpClient(setup)
}

class KitApi(baseUrl: String, private val client: HttpClient = kitHttpClient()) {
    val baseUrl: String = normaliseBase(baseUrl)

    /** One call: JSON in, JSON object out, or a KitApiError. */
    suspend fun request(
        path: String,
        method: String = "GET",
        body: JsonElement? = null,
        bookingToken: String? = null,
        orderToken: String? = null,
        hostCode: String? = null,
    ): JsonObject {
        val url = "$baseUrl$path"
        val payload = body?.toString() ?: if (method == "POST") "{}" else null
        val status: Int
        val text: String
        try {
            val res = client.request(url) {
                this.method = HttpMethod.parse(method)
                header("Accept", "application/json")
                if (!bookingToken.isNullOrEmpty()) header("X-Booking-Token", bookingToken)
                if (!orderToken.isNullOrEmpty()) header("X-Order-Token", orderToken)
                if (!hostCode.isNullOrEmpty()) header("X-Host-Code", hostCode)
                if (payload != null) setBody(TextContent(payload, ContentType.Application.Json))
            }
            status = res.status.value
            text = res.bodyAsText()
        } catch (e: CancellationException) {
            throw e
        } catch (e: KitApiError) {
            throw e
        } catch (e: Exception) {
            val timeout = e is HttpRequestTimeoutException || e::class.simpleName?.contains("Timeout") == true
            if (timeout) throw KitApiError("The kit server at $baseUrl did not answer in time.", "timeout", 0, url)
            throw KitApiError("Can't reach the kit server at $baseUrl.", "network", 0, url)
        }

        val json: JsonObject? = if (text.isBlank()) JsonObject(emptyMap()) else {
            runCatching { KitJson.parseToJsonElement(text).jsonObject }.getOrNull()
        }
        if (status !in 200..299) {
            val code = (json?.get("error") as? JsonPrimitive)?.takeIf { it.isString }?.content ?: "http_$status"
            val message = (json?.get("message") as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() }?.content
                ?: "The kit server answered $status."
            throw KitApiError(message, code, status, url, json ?: JsonObject(emptyMap()))
        }
        return json ?: throw KitApiError(
            "The kit server at $baseUrl did not answer with JSON. Is apiUrl pointing at the kit's web app?",
            "bad_response", status, url,
        )
    }

    private suspend fun <T> get(path: String, strategy: DeserializationStrategy<T>, bookingToken: String? = null, orderToken: String? = null, hostCode: String? = null): T =
        decode(request(path, "GET", null, bookingToken, orderToken, hostCode), strategy, path)

    private suspend fun <T> post(path: String, body: JsonObject, strategy: DeserializationStrategy<T>, bookingToken: String? = null, hostCode: String? = null): T =
        decode(request(path, "POST", body, bookingToken, null, hostCode), strategy, path)

    private fun <T> decode(json: JsonObject, strategy: DeserializationStrategy<T>, path: String): T = try {
        KitJson.decodeFromJsonElement(strategy, json)
    } catch (e: SerializationException) {
        throw KitApiError("The kit server's answer to $path is not what this app expects.", "bad_response", 200, "$baseUrl$path")
    } catch (e: IllegalArgumentException) {
        throw KitApiError("The kit server's answer to $path is not what this app expects.", "bad_response", 200, "$baseUrl$path")
    }

    private val empty = JsonObject(emptyMap())
    private fun id(value: String) = encodeUriComponent(value)

    /** A file the kit's web app serves (the theme photo, a product image), or null when it cannot be fetched. */
    suspend fun bytes(url: String): ByteArray? = try {
        val res = client.request(url) { this.method = HttpMethod.Get }
        if (res.status.value in 200..299) res.body<ByteArray>() else null
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    // ---- Public ----
    suspend fun health(): JsonObject = request("/api/kit/health")
    suspend fun config(): ServerConfig = get("/api/kit/config", ServerConfig.serializer())
    suspend fun slots(date: String): SlotsAnswer = get("/api/kit/slots?date=${id(date)}", SlotsAnswer.serializer())
    suspend fun sessions(): List<Session> = get("/api/kit/sessions", SessionsAnswer.serializer()).sessions

    suspend fun book(name: String, email: String, notes: String = "", startsAt: String? = null, sessionId: String? = null): BookAnswer =
        post("/api/kit/bookings", buildJsonObject {
            put("name", name)
            put("email", email)
            put("notes", notes)
            if (startsAt != null) put("startsAt", startsAt)
            if (sessionId != null) put("sessionId", sessionId)
        }, BookAnswer.serializer())

    suspend fun booking(bookingId: String, token: String?): BookingWithSession =
        get("/api/kit/bookings/${id(bookingId)}", BookingWithSession.serializer(), bookingToken = token.orEmpty())

    suspend fun checkin(bookingId: String, token: String?): Booking =
        post("/api/kit/bookings/${id(bookingId)}/checkin", empty, BookingAnswer.serializer(), bookingToken = token.orEmpty()).booking

    suspend fun join(bookingId: String, token: String?): Join =
        checked(post("/api/kit/bookings/${id(bookingId)}/join", empty, JoinAnswer.serializer(), bookingToken = token.orEmpty()).join, "/api/kit/bookings/${id(bookingId)}/join")

    /** A join answer must say which conference the token is for: the SDK opens https://<domain>, nothing else. */
    private fun checked(join: Join, path: String): Join {
        if (join.domain.isBlank() || join.meetingId.isBlank()) {
            throw KitApiError("The kit server's join answer has no meeting domain or meeting ID.", "bad_response", 200, "$baseUrl$path")
        }
        return join
    }

    /** Pays a booking: a Stripe Checkout page to open (checkoutUrl), or paid at once (test payments). */
    suspend fun pay(bookingId: String, token: String?, returnUrl: String? = null): PayAnswer =
        post("/api/kit/bookings/${id(bookingId)}/pay", buildJsonObject { if (returnUrl != null) put("returnUrl", returnUrl) },
            PayAnswer.serializer(), bookingToken = token.orEmpty())

    suspend fun products(): List<Product> = get("/api/kit/products", ProductsAnswer.serializer()).products

    suspend fun order(productId: String, quantity: Int, name: String, email: String, returnUrl: String? = null): OrderAnswer =
        post("/api/kit/orders", buildJsonObject {
            put("productId", productId)
            put("quantity", quantity)
            put("name", name)
            put("email", email)
            if (returnUrl != null) put("returnUrl", returnUrl)
        }, OrderAnswer.serializer())

    suspend fun getOrder(orderId: String, token: String?): Order =
        get("/api/kit/orders/${id(orderId)}", OrderOnly.serializer(), orderToken = token.orEmpty()).order

    // ---- Host (X-Host-Code) ----
    inner class Host {
        suspend fun login(code: String): JsonObject = request("/api/kit/host/login", "POST", buildJsonObject { put("code", code) })
        suspend fun overview(code: String): Overview = get("/api/kit/host/overview", Overview.serializer(), hostCode = code)
        suspend fun admit(code: String, bookingId: String): Booking =
            post("/api/kit/host/bookings/${id(bookingId)}/admit", empty, BookingAnswer.serializer(), hostCode = code).booking
        suspend fun join(code: String, sessionId: String, name: String? = null): Join =
            checked(post("/api/kit/host/sessions/${id(sessionId)}/join", buildJsonObject { if (!name.isNullOrEmpty()) put("name", name) },
                JoinAnswer.serializer(), hostCode = code).join, "/api/kit/host/sessions/${id(sessionId)}/join")
        /** Silent observer (use cases with observer: true; 404 otherwise). */
        suspend fun observe(code: String, sessionId: String, name: String? = null): Join =
            checked(post("/api/kit/host/sessions/${id(sessionId)}/observe", buildJsonObject { if (!name.isNullOrEmpty()) put("name", name) },
                JoinAnswer.serializer(), hostCode = code).join, "/api/kit/host/sessions/${id(sessionId)}/observe")
        suspend fun createSession(code: String, title: String, startsAt: String, durationMin: Int, capacity: Int): Session =
            post("/api/kit/host/sessions", buildJsonObject {
                put("title", title)
                put("startsAt", startsAt)
                put("durationMin", durationMin)
                put("capacity", capacity)
            }, SessionAnswer.serializer(), hostCode = code).session
        suspend fun conference(code: String): ConferenceAnswer = get("/api/kit/host/conference", ConferenceAnswer.serializer(), hostCode = code)
        suspend fun saveConference(code: String, body: JsonObject): ConferenceSettings =
            post("/api/kit/host/conference", body, SettingsAnswer.serializer(), hostCode = code).settings
        suspend fun resetConference(code: String): ConferenceSettings =
            post("/api/kit/host/conference/reset", empty, SettingsAnswer.serializer(), hostCode = code).settings
        suspend fun webhookTest(code: String): WebhookEvent = post("/api/kit/host/webhook-test", empty, EventAnswer.serializer(), hostCode = code).event
        suspend fun contacts(code: String): List<Contact> = get("/api/kit/host/contacts", ContactsAnswer.serializer(), hostCode = code).contacts
        suspend fun recordings(code: String): List<Recording> = get("/api/kit/host/recordings", RecordingsAnswer.serializer(), hostCode = code).recordings
    }

    val host = Host()
}
