// The device's private store on iOS: generic passwords in the Keychain (this app's service), so the host code and the
// booking and order tokens stay on this device. When the Keychain refuses (an unsigned build), values live in memory.
package io.meethour.starterkit.platform

import io.meethour.starterkit.storage.SecureValues
import kotlinx.cinterop.BetaInteropApi
import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.cinterop.alloc
import kotlinx.cinterop.memScoped
import kotlinx.cinterop.ptr
import kotlinx.cinterop.value
import platform.CoreFoundation.CFDictionaryAddValue
import platform.CoreFoundation.CFDictionaryCreateMutable
import platform.CoreFoundation.CFMutableDictionaryRef
import platform.CoreFoundation.CFRelease
import platform.CoreFoundation.CFTypeRef
import platform.CoreFoundation.CFTypeRefVar
import platform.CoreFoundation.kCFBooleanTrue
import platform.CoreFoundation.kCFTypeDictionaryKeyCallBacks
import platform.CoreFoundation.kCFTypeDictionaryValueCallBacks
import platform.Foundation.CFBridgingRelease
import platform.Foundation.CFBridgingRetain
import platform.Foundation.NSData
import platform.Foundation.NSString
import platform.Foundation.NSUTF8StringEncoding
import platform.Foundation.create
import platform.Foundation.dataUsingEncoding
import platform.Security.SecItemAdd
import platform.Security.SecItemCopyMatching
import platform.Security.SecItemDelete
import platform.Security.errSecSuccess
import platform.Security.kSecAttrAccessible
import platform.Security.kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
import platform.Security.kSecAttrAccount
import platform.Security.kSecAttrService
import platform.Security.kSecClass
import platform.Security.kSecClassGenericPassword
import platform.Security.kSecMatchLimit
import platform.Security.kSecMatchLimitOne
import platform.Security.kSecReturnData
import platform.Security.kSecValueData

@OptIn(ExperimentalForeignApi::class, BetaInteropApi::class)
class KeychainValues(private val service: String = "io.meethour.starterkit") : SecureValues {
    /** Values that could not go to the Keychain, for this run. */
    private val memory = mutableMapOf<String, String>()
    /** What was read from or written to the Keychain already (null = none), so each value is read once. */
    private val cache = mutableMapOf<String, String?>()

    /** A Keychain query for [name]; [extra] adds more keys. The caller releases it. */
    private fun query(name: String, extra: CFMutableDictionaryRef.() -> Unit = {}): CFMutableDictionaryRef? {
        val q = CFDictionaryCreateMutable(null, 0, kCFTypeDictionaryKeyCallBacks.ptr, kCFTypeDictionaryValueCallBacks.ptr) ?: return null
        CFDictionaryAddValue(q, kSecClass, kSecClassGenericPassword)
        addObject(q, kSecAttrService, service)
        addObject(q, kSecAttrAccount, name)
        q.extra()
        return q
    }

    private fun addObject(q: CFMutableDictionaryRef, key: CFTypeRef?, value: Any) {
        val ref = CFBridgingRetain(value)
        CFDictionaryAddValue(q, key, ref)
        CFRelease(ref)
    }

    override fun get(name: String): String? {
        memory[name]?.let { return it }
        if (cache.containsKey(name)) return cache[name]
        return read(name).also { cache[name] = it }
    }

    private fun read(name: String): String? {
        val q = query(name) {
            CFDictionaryAddValue(this, kSecReturnData, kCFBooleanTrue)
            CFDictionaryAddValue(this, kSecMatchLimit, kSecMatchLimitOne)
        } ?: return null
        return memScoped {
            val result = alloc<CFTypeRefVar>()
            val status = SecItemCopyMatching(q, result.ptr)
            CFRelease(q)
            if (status != errSecSuccess) return@memScoped null
            val data = CFBridgingRelease(result.value) as? NSData ?: return@memScoped null
            NSString.create(data = data, encoding = NSUTF8StringEncoding)?.toString()
        }
    }

    override fun set(name: String, value: String) {
        remove(name)
        cache[name] = value
        val data = NSString.create(string = value).dataUsingEncoding(NSUTF8StringEncoding)
        val q = query(name) {
            if (data != null) addObject(this, kSecValueData, data)
            CFDictionaryAddValue(this, kSecAttrAccessible, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
        }
        val status = if (q != null && data != null) SecItemAdd(q, null) else -1
        q?.let { CFRelease(it) }
        if (status != errSecSuccess) memory[name] = value
    }

    override fun remove(name: String) {
        memory.remove(name)
        cache[name] = null
        val q = query(name) ?: return
        SecItemDelete(q)
        CFRelease(q)
    }
}
