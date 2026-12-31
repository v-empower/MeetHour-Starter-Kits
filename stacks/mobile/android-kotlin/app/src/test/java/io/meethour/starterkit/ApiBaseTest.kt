package io.meethour.starterkit

import io.meethour.starterkit.api.encodeUriComponent
import io.meethour.starterkit.api.normaliseBase
import io.meethour.starterkit.api.resolveApiBase
import org.junit.Assert.assertEquals
import org.junit.Test

class ApiBaseTest {
    @Test
    fun usesTheExplicitAddressElseTheEmulatorHost() {
        assertEquals("http://192.168.1.20:3000", resolveApiBase("http://192.168.1.20:3000/", null))
        assertEquals("http://kit.example.com", resolveApiBase("kit.example.com", null))
        assertEquals("http://10.0.2.2:3000", resolveApiBase("", null))
        assertEquals("http://10.0.2.2:3000", resolveApiBase(null, null))
        assertEquals("http://10.0.2.2:3000", resolveApiBase("   ", 0))
    }

    @Test
    fun usesTheWebStacksPortFromKitConfig() {
        assertEquals("http://10.0.2.2:8000", resolveApiBase(null, 8000))
        assertEquals("http://10.0.2.2:4200", resolveApiBase("", 4200))
        assertEquals("http://192.168.1.20:5000", resolveApiBase("http://192.168.1.20:5000", 8080))
        assertEquals("http://localhost:13101", resolveApiBase(null, 13101, emulatorHost = "localhost"))
    }

    @Test
    fun normalisesBaseUrls() {
        assertEquals("https://kit.example.com", normaliseBase("https://kit.example.com///"))
        assertEquals("HTTPS://kit.example.com", normaliseBase("HTTPS://kit.example.com"))
        assertEquals("", normaliseBase("  "))
    }

    @Test
    fun encodesLikeEncodeUriComponent() {
        assertEquals("b%2F..%2Fx", encodeUriComponent("b/../x"))
        assertEquals("a%20b%26c%3Dd", encodeUriComponent("a b&c=d"))
        assertEquals("-_.!~*'()", encodeUriComponent("-_.!~*'()"))
        assertEquals("%C3%A9", encodeUriComponent("é"))
    }
}
