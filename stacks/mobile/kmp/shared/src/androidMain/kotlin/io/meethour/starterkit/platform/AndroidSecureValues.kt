// The device's private store on Android: values in SharedPreferences as AES-GCM ciphertext, with a key that never
// leaves the Android Keystore. The app has no backup (AndroidManifest.xml), so they stay on this phone. The Keystore
// is a separate service: values are read once in the background and kept in memory, and writes are encrypted and saved
// on a background thread, so the screens never wait for it.
package io.meethour.starterkit.platform

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import io.meethour.starterkit.storage.SecureValues
import java.security.KeyStore
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class AndroidSecureValues(context: Context) : SecureValues {
    private val prefs: SharedPreferences = context.getSharedPreferences("kit.secure", Context.MODE_PRIVATE)
    /** Plain values by name (null = none). When the Keystore refuses, values live here for this run only. */
    private val cache = ConcurrentHashMap<String, Box>()
    private val writer = Executors.newSingleThreadExecutor { r -> Thread(r, "kit-store").apply { isDaemon = true } }
    @Volatile private var secretKey: SecretKey? = null

    private class Box(val value: String?)

    init {
        // Read everything once, off the main thread, so the first screens find the values in memory.
        writer.execute {
            runCatching { for (name in prefs.all.keys) cache.putIfAbsent(name, Box(decrypt(prefs.getString(name, null)))) }
        }
    }

    private fun key(): SecretKey = secretKey ?: synchronized(this) {
        secretKey ?: run {
            val ks = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.secretKey ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
                init(
                    KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build(),
                )
                generateKey()
            }
        }.also { secretKey = it }
    }

    private fun decrypt(stored: String?): String? {
        if (stored == null) return null
        return try {
            val bytes = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_SIZE))
            String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8)
        } catch (e: Exception) {
            null
        }
    }

    override fun get(name: String): String? {
        cache[name]?.let { return it.value }
        val value = decrypt(prefs.getString(name, null))
        return (cache.putIfAbsent(name, Box(value)) ?: Box(value)).value
    }

    override fun set(name: String, value: String) {
        cache[name] = Box(value)
        writer.execute {
            try {
                val cipher = Cipher.getInstance(TRANSFORMATION)
                cipher.init(Cipher.ENCRYPT_MODE, key())
                val sealed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
                prefs.edit().putString(name, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
            } catch (e: Exception) {
                // The Keystore refused (some emulators, a locked profile): the value stays in memory for this run.
            }
        }
    }

    override fun remove(name: String) {
        cache[name] = Box(null)
        writer.execute { prefs.edit().remove(name).apply() }
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "io.meethour.starterkit.store"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_SIZE = 12
    }
}
