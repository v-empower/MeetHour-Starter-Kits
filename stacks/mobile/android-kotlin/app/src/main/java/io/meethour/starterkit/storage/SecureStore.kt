// What the app keeps on the device, encrypted with an AES key that never leaves the Android Keystore:
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the home
//    screen can offer "Your bookings" again;
//  - each order's private token (live shopping, fundraising), so the shop can show its status.
// The values sit in SharedPreferences as AES-GCM ciphertext; the app has no backup (AndroidManifest.xml), so they stay
// on this phone.
package io.meethour.starterkit.storage

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import io.meethour.starterkit.kit.KitJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Serializable
data class SavedBooking(val id: String, val title: String, val startsAt: String, val durationMin: Int)

@Serializable
data class SavedOrder(val id: String, val token: String)

class SecureStore(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("kit.secure", Context.MODE_PRIVATE)
    // When the Keystore refuses (some emulators, a locked profile), values live in memory for this run only.
    private val memory = mutableMapOf<String, String?>()

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    @Synchronized
    fun get(name: String): String? {
        if (memory.containsKey(name)) return memory[name]
        val stored = prefs.getString(name, null) ?: return null
        return try {
            val bytes = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_SIZE))
            String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8)
        } catch (e: Exception) {
            null
        }
    }

    @Synchronized
    fun set(name: String, value: String) {
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val sealed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            prefs.edit().putString(name, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
            memory.remove(name)
        } catch (e: Exception) {
            memory[name] = value
        }
    }

    @Synchronized
    fun remove(name: String) {
        memory.remove(name)
        prefs.edit().remove(name).apply()
    }

    // ---- Host code ----
    fun getHostCode(): String? = get(HOST_CODE)
    fun setHostCode(code: String) = set(HOST_CODE, code)
    fun clearHostCode() = remove(HOST_CODE)

    // ---- Bookings ----
    fun getBookingToken(bookingId: String): String? = get(tokenKey(bookingId))

    fun listBookings(): List<SavedBooking> {
        val raw = get(BOOKINGS) ?: return emptyList()
        return runCatching { KitJson.decodeFromString(ListSerializer(SavedBooking.serializer()), raw) }.getOrDefault(emptyList())
    }

    /** Remembers a booking and its guest token (newest first, the last few only). */
    @Synchronized
    fun saveBooking(booking: SavedBooking, token: String) {
        set(tokenKey(booking.id), token)
        val list = listBookings().filter { it.id != booking.id }
        val keep = (listOf(booking) + list).take(MAX_SAVED)
        for (dropped in list.drop(MAX_SAVED - 1)) remove(tokenKey(dropped.id))
        set(BOOKINGS, KitJson.encodeToString(ListSerializer(SavedBooking.serializer()), keep))
    }

    @Synchronized
    fun forgetBooking(bookingId: String) {
        remove(tokenKey(bookingId))
        set(BOOKINGS, KitJson.encodeToString(ListSerializer(SavedBooking.serializer()), listBookings().filter { it.id != bookingId }))
    }

    // ---- Orders (live shopping, fundraising): each order's private token, the last few ----
    fun listOrders(): List<SavedOrder> {
        val raw = get(ORDERS) ?: return emptyList()
        return runCatching { KitJson.decodeFromString(ListSerializer(SavedOrder.serializer()), raw) }.getOrDefault(emptyList())
    }

    @Synchronized
    fun saveOrder(orderId: String, token: String) {
        val keep = (listOrders().filter { it.id != orderId } + SavedOrder(orderId, token)).takeLast(MAX_ORDERS)
        set(ORDERS, KitJson.encodeToString(ListSerializer(SavedOrder.serializer()), keep))
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "io.meethour.starterkit.store"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_SIZE = 12
        const val HOST_CODE = "kit.hostCode"
        const val BOOKINGS = "kit.bookings"
        const val MAX_SAVED = 5
        const val ORDERS = "kit.orders"
        const val MAX_ORDERS = 20
        fun safe(id: String) = id.replace(Regex("[^A-Za-z0-9._-]"), "_")
        fun tokenKey(bookingId: String) = "kit.booking.${safe(bookingId)}"
    }
}
