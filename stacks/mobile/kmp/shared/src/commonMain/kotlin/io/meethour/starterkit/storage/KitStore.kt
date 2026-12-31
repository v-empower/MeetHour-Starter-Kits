// What the app keeps on the device: the host code after a successful sign-in, each booking's private guest token (the
// only key to that booking) with a short list of recent bookings for the home screen, each order's private token (live
// shopping, fundraising), and the kit server address chosen in Settings. The values are kept by [SecureValues]:
// Android encrypts them with a key in the Android Keystore, iOS keeps them in the Keychain.
package io.meethour.starterkit.storage

import io.meethour.starterkit.kit.KitJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer

/** Small private values on the device (text by name). */
interface SecureValues {
    fun get(name: String): String?
    fun set(name: String, value: String)
    fun remove(name: String)
}

/** Values in memory only (tests, and a fallback when the device store refuses). */
class MemoryValues : SecureValues {
    private val map = mutableMapOf<String, String>()
    override fun get(name: String): String? = map[name]
    override fun set(name: String, value: String) { map[name] = value }
    override fun remove(name: String) { map.remove(name) }
}

@Serializable
data class SavedBooking(val id: String, val title: String, val startsAt: String, val durationMin: Int)

@Serializable
data class SavedOrder(val id: String, val token: String)

class KitStore(private val values: SecureValues) {
    private val bookings = ListSerializer(SavedBooking.serializer())
    private val orders = ListSerializer(SavedOrder.serializer())

    // ---- Host code ----
    fun getHostCode(): String? = values.get(HOST_CODE)
    fun setHostCode(code: String) = values.set(HOST_CODE, code)
    fun clearHostCode() = values.remove(HOST_CODE)

    // ---- Kit server address (Settings) ----
    fun getApiBase(): String? = values.get(API_BASE)?.takeIf { it.isNotBlank() }
    fun setApiBase(url: String) = values.set(API_BASE, url)
    fun clearApiBase() = values.remove(API_BASE)

    // ---- Bookings ----
    fun getBookingToken(bookingId: String): String? = values.get(tokenKey(bookingId))

    fun listBookings(): List<SavedBooking> {
        val raw = values.get(BOOKINGS) ?: return emptyList()
        return runCatching { KitJson.decodeFromString(bookings, raw) }.getOrDefault(emptyList())
    }

    /** Remembers a booking and its guest token (newest first, the last few only). */
    fun saveBooking(booking: SavedBooking, token: String) {
        values.set(tokenKey(booking.id), token)
        val list = listBookings().filter { it.id != booking.id }
        val keep = (listOf(booking) + list).take(MAX_SAVED)
        for (dropped in list.drop(MAX_SAVED - 1)) values.remove(tokenKey(dropped.id))
        values.set(BOOKINGS, KitJson.encodeToString(bookings, keep))
    }

    fun forgetBooking(bookingId: String) {
        values.remove(tokenKey(bookingId))
        values.set(BOOKINGS, KitJson.encodeToString(bookings, listBookings().filter { it.id != bookingId }))
    }

    // ---- Orders (live shopping, fundraising): each order's private token, the last few ----
    fun listOrders(): List<SavedOrder> {
        val raw = values.get(ORDERS) ?: return emptyList()
        return runCatching { KitJson.decodeFromString(orders, raw) }.getOrDefault(emptyList())
    }

    fun saveOrder(orderId: String, token: String) {
        val keep = (listOrders().filter { it.id != orderId } + SavedOrder(orderId, token)).takeLast(MAX_ORDERS)
        values.set(ORDERS, KitJson.encodeToString(orders, keep))
    }

    private companion object {
        const val HOST_CODE = "kit.hostCode"
        const val API_BASE = "kit.apiBase"
        const val BOOKINGS = "kit.bookings"
        const val MAX_SAVED = 5
        const val ORDERS = "kit.orders"
        const val MAX_ORDERS = 20
        fun safe(id: String) = id.replace(Regex("[^A-Za-z0-9._-]"), "_")
        fun tokenKey(bookingId: String) = "kit.booking.${safe(bookingId)}"
    }
}
