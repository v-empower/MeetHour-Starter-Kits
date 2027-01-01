// The kit's data: the theme catalog (kit/catalog.json), kit.config.json and the kit API's objects
// (contract/kit-api.md). Unknown fields are ignored and missing ones get defaults, so an older or newer kit server
// still works.
package io.meethour.starterkit.kit

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** How the app reads JSON: lenient about extra, missing and null fields. */
val KitJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
    isLenient = true
}

/** A text field the server may send as a number or null (recording durations, contact ids). */
object AnyText : KSerializer<String> {
    override val descriptor = PrimitiveSerialDescriptor("AnyText", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder): String {
        val element = (decoder as? JsonDecoder)?.decodeJsonElement() ?: return decoder.decodeString()
        return if (element is JsonPrimitive && element !is JsonNull) element.content else ""
    }
    override fun serialize(encoder: Encoder, value: String) = encoder.encodeString(value)
}

// ---- Catalog ----

@Serializable
data class ThemeColors(
    val primary: String,
    @SerialName("primary_hover") val primaryHover: String = primary,
    val dark: String,
    val accent: String,
    @SerialName("on_primary") val onPrimary: String? = null,
)

@Serializable
data class ThemeTexts(
    val title: String = "",
    val text1: String = "",
    val text2: String = "",
    @SerialName("features_title") val featuresTitle: String = "",
    @SerialName("features_text") val featuresText: String = "",
    @SerialName("video_title") val videoTitle: String = "",
    @SerialName("video_text") val videoText: String = "",
    val features: List<List<String>> = emptyList(),
    val videofeatures: List<List<String>> = emptyList(),
)

@Serializable
data class Theme(
    val key: String,
    val name: String = "",
    val group: String? = null,
    val summary: String = "",
    val tagline: String = "",
    val icon: String = "circle",
    val colors: ThemeColors,
    val photo: String = "",
    val photoUrl: String? = null,
    val defaultUseCase: String? = null,
    val logo: String? = null,
    val texts: ThemeTexts,
    val featureIcons: List<String> = emptyList(),
    val videoFeatureIcons: List<String> = emptyList(),
)

@Serializable
data class BookCopy(
    val title: String = "",
    val intro: String = "",
    val slots: String = "",
    val noSlots: String = "",
    val name: String = "",
    val email: String = "",
    val notes: String? = null,
    val submit: String = "",
    val done: String = "",
    val doneText: String = "",
    val seats: String? = null,
    val full: String? = null,
)

@Serializable
data class WaitingCopy(
    val title: String = "",
    val text: String = "",
    val admitted: String = "",
    val checkin: String = "",
    val tips: List<String> = emptyList(),
)

@Serializable
data class VisitCopy(val title: String = "", val leave: String = "", val ended: String = "")

@Serializable
data class HostCopy(
    val title: String = "",
    val waiting: String = "",
    val upcoming: String = "",
    val admit: String = "",
    val join: String = "",
    val empty: String = "",
)

/** Payment texts (contract 1.1). */
@Serializable
data class PayCopy(
    val title: String = "Payment",
    val button: String = "Pay {amount}",
    val test: String = "Test payment: no money is taken.",
    val paid: String = "Paid",
    val unpaid: String = "Not paid yet",
    val required: String = "Please pay to join.",
    val redirect: String = "Opening the secure payment page…",
    val back: String = "Back from payment? Refresh to see it.",
)

@Serializable
data class ShopCopy(
    val title: String = "Shop",
    val buy: String = "Buy",
    val quantity: String = "Quantity",
    val ordered: String = "Thank you! Your order is paid.",
    val orders: String = "Orders",
    val empty: String = "No orders yet.",
)

@Serializable
data class ObserverCopy(
    val button: String = "Observe silently",
    val title: String = "Observing",
    val hint: String = "You watch without being shown.",
    val visible: String = "Demo: the observer is visible to others.",
)

/** Demo-mode notes (contract: Scheduling). */
@Serializable
data class DemoCopy(val booked: String = "", val scheduled: String = "Scheduled on Meet Hour")

@Serializable
data class Copy(
    val cta: String = "",
    val steps: List<List<String>> = emptyList(),
    val book: BookCopy = BookCopy(),
    val waiting: WaitingCopy = WaitingCopy(),
    val visit: VisitCopy = VisitCopy(),
    val host: HostCopy = HostCopy(),
    val pay: PayCopy = PayCopy(),
    val shop: ShopCopy = ShopCopy(),
    val observer: ObserverCopy = ObserverCopy(),
    val plan: Map<String, String> = emptyMap(),
    val demo: DemoCopy = DemoCopy(),
)

@Serializable
data class SessionInfo(val noun: String = "session", val nounPlural: String = "sessions", val durationMin: Int = 30, val capacity: Int = 1)

/** A product of a use case that sells (catalog; the API answers them as Product with imageUrl). */
@Serializable
data class CatalogProduct(val id: String, val name: String = "", val description: String = "", val price: Long = 0, val currency: String = "USD", val image: String = "")

/** A use case's payment (contract 1.1): paid bookings, or products. */
@Serializable
data class PaymentInfo(val mode: String? = null, val price: Long = 0, val currency: String = "USD", val label: String = "")

@Serializable
data class UseCase(
    val key: String,
    val name: String = "",
    val shortName: String = "",
    val summary: String = "",
    val status: String? = null,
    val plan: String? = null,
    val flow: String,
    val hostLabel: String = "Host",
    val guestLabel: String = "Guest",
    val pages: List<String> = emptyList(),
    val admit: Boolean = false,
    val copy: Copy,
    val session: SessionInfo,
    val payment: PaymentInfo? = null,
    val products: List<CatalogProduct> = emptyList(),
    val observer: Boolean = false,
    val whiteLabel: Boolean = false,
    val conference: JsonObject? = null,
)

@Serializable
data class ToolbarButton(val value: String, val label: String = value)

@Serializable
data class ConfigOption(
    val key: String,
    val kind: String,
    val label: String = key,
    val values: List<String> = emptyList(),
    val min: Int? = null,
    val max: Int? = null,
)

@Serializable
data class CatalogConference(val toolbar: List<ToolbarButton> = emptyList(), val configOptions: List<ConfigOption> = emptyList())

@Serializable
data class Catalog(
    val version: String = "",
    val themes: List<Theme>,
    val useCases: Map<String, UseCase>,
    val conference: CatalogConference = CatalogConference(),
)

/** kit.config.json as the generator writes it (the app reads theme, useCase, appName, apiUrl, apiPort, brand). */
@Serializable
data class KitConfig(
    val theme: String? = null,
    val useCase: String? = null,
    val appName: String? = null,
    val apiUrl: String? = null,
    val apiPort: Int? = null,
    val brand: JsonObject? = null,
)

// ---- Kit API objects ----

@Serializable
data class Session(
    val id: String,
    val title: String = "",
    val kind: String = "slot",
    val startsAt: String = "",
    val durationMin: Int = 30,
    val capacity: Int = 1,
    val seatsLeft: Int = 0,
    val status: String = "scheduled",
    val hasMeeting: Boolean = false,
)

@Serializable
data class Booking(
    val id: String,
    val sessionId: String = "",
    val name: String = "",
    val email: String = "",
    val notes: String = "",
    val status: String = "booked",
    /** none | unpaid | paid (contract 1.1). */
    val paymentStatus: String = "none",
    val amount: Long? = null,
    val currency: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class JoinConference(
    val toolbar: List<String>? = null,
    val config: JsonObject? = null,
    val featureFlags: JsonObject? = null,
)

@Serializable
data class Join(
    /** The conference the token is for (demo: the demo answer's domain): the SDK's server URL. */
    val domain: String = "",
    val meetingId: String,
    val jwt: String = "",
    val passcode: String = "",
    val apiKey: String? = null,
    val displayName: String = "",
    val role: String = "guest",
    val demo: Boolean = false,
    val expiresAt: String? = null,
    val scriptUrl: String? = null,
    val apiBase: String? = null,
    val conference: JoinConference? = null,
    val joinUrl: String? = null,
    /** Demo mode: the silent observer is shown to others (contract 1.1). */
    val observerVisible: Boolean = false,
)

@Serializable
data class WebhookEvent(
    val id: String,
    val type: String = "",
    val meetingId: String = "",
    val receivedAt: String = "",
    val verified: Boolean? = null,
    val data: JsonElement? = null,
)

/** GET /api/kit/config payments (contract 1.1); null when the use case takes no payments. */
@Serializable
data class Payments(val provider: String = "test", val mode: String? = null, val price: Long? = null, val currency: String? = null, val label: String? = null)

@Serializable
data class ServerConfig(
    val mode: String = "demo",
    val appName: String? = null,
    val theme: JsonObject? = null,
    val useCase: JsonObject? = null,
    val hostCodeHint: String? = null,
    val payments: Payments? = null,
)

@Serializable
data class Slot(val startsAt: String, val available: Boolean = false)

@Serializable
data class SlotsAnswer(val date: String = "", val timezone: String = "", val slots: List<Slot> = emptyList())

@Serializable
data class BookingWithSession(val booking: Booking, val session: Session)

@Serializable
data class SessionWithBookings(val session: Session, val bookings: List<Booking> = emptyList())

@Serializable
data class Product(
    val id: String,
    val name: String = "",
    val description: String = "",
    val price: Long = 0,
    val currency: String = "USD",
    val imageUrl: String? = null,
)

@Serializable
data class Order(
    val id: String,
    val productId: String = "",
    val productName: String = "",
    val quantity: Int = 1,
    val amount: Long = 0,
    val currency: String = "USD",
    val buyerName: String = "",
    val buyerEmail: String = "",
    val status: String = "unpaid",
    val createdAt: String = "",
    val paidAt: String? = null,
)

@Serializable
data class Overview(
    val waiting: List<BookingWithSession> = emptyList(),
    val upcoming: List<SessionWithBookings> = emptyList(),
    val events: List<WebhookEvent> = emptyList(),
    val orders: List<Order> = emptyList(),
    val mode: String = "demo",
)

@Serializable
data class ConferenceSettings(
    val toolbar: List<String> = emptyList(),
    val ui: JsonObject = JsonObject(emptyMap()),
    val config: JsonObject = JsonObject(emptyMap()),
    val meetingOptions: List<String> = emptyList(),
    val themeColors: Boolean = true,
    val configSource: String = "kit",
)

@Serializable
data class ConferenceAnswer(
    val settings: ConferenceSettings,
    val toolbar: List<ToolbarButton> = emptyList(),
    val configOptions: List<ConfigOption> = emptyList(),
    val mode: String = "demo",
)

@Serializable
data class Contact(
    @Serializable(with = AnyText::class) val id: String = "",
    @Serializable(with = AnyText::class) val name: String = "",
    @Serializable(with = AnyText::class) val email: String = "",
)

@Serializable
data class Recording(
    @Serializable(with = AnyText::class) val name: String = "",
    @Serializable(with = AnyText::class) val date: String = "",
    @Serializable(with = AnyText::class) val duration: String = "",
    @Serializable(with = AnyText::class) val meetingId: String = "",
)
