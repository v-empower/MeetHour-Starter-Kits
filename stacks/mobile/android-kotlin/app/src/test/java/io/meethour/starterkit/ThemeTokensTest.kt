package io.meethour.starterkit

import io.meethour.starterkit.kit.ThemeColors
import io.meethour.starterkit.kit.Tokens
import io.meethour.starterkit.kit.contrast
import io.meethour.starterkit.kit.heroGradient
import io.meethour.starterkit.kit.hexToRgb
import io.meethour.starterkit.kit.liftOn
import io.meethour.starterkit.kit.mix
import io.meethour.starterkit.kit.readableOn
import io.meethour.starterkit.kit.rgbToHex
import io.meethour.starterkit.kit.tokens
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The theme tokens match the React Native kit's exactly (rn-theme-tokens.json: src/theme.ts tokens() and heroGradient()
 * for the 22 themes) and keep every text readable, as the React Native theme tests check.
 */
class ThemeTokensTest {
    private val fixture: Map<String, JsonObject> =
        Json.parseToJsonElement(TestKit.resource("rn-theme-tokens.json")).jsonObject["themes"]!!.jsonObject.mapValues { it.value.jsonObject }

    private fun colors(key: String): ThemeColors {
        val c = fixture.getValue(key)["colors"]!!.jsonObject
        return ThemeColors(
            primary = c["primary"]!!.jsonPrimitive.content,
            primaryHover = c["primary_hover"]!!.jsonPrimitive.content,
            dark = c["dark"]!!.jsonPrimitive.content,
            accent = c["accent"]!!.jsonPrimitive.content,
        )
    }

    @Test
    fun readsAndWritesHexColours() {
        assertArrayEquals(doubleArrayOf(15.0, 118.0, 110.0), hexToRgb("#0f766e"), 0.0)
        assertArrayEquals(doubleArrayOf(255.0, 255.0, 255.0), hexToRgb("#fff"), 0.0)
        assertArrayEquals(doubleArrayOf(0.0, 0.0, 0.0), hexToRgb("nope"), 0.0)
        assertEquals("#0f766e", rgbToHex(doubleArrayOf(15.0, 118.0, 110.0)))
        assertEquals("#ff0080", rgbToHex(doubleArrayOf(300.0, -4.0, 127.6)))
    }

    @Test
    fun mixesAndMeasuresContrastLikeWcag() {
        assertEquals("#808080", mix("#000000", "#ffffff", 0.5))
        assertEquals(21.0, contrast("#000000", "#ffffff"), 0.1)
        assertEquals(1.0, contrast("#777777", "#777777"), 1e-5)
        assertTrue(contrast(readableOn("#fde047", "#ffffff"), "#ffffff") >= 4.5)
        assertTrue(contrast(liftOn("#1e3a8a", "#0b1020"), "#0b1020") >= 4.5)
    }

    @Test
    fun hasThe22ThemesOfTheCatalog() {
        assertEquals(22, fixture.size)
        assertEquals(22, TestKit.catalog.themes.size)
        for (t in TestKit.catalog.themes) assertEquals(t.key, fixture.getValue(t.key)["colors"]!!.jsonObject["primary"]!!.jsonPrimitive.content, t.colors.primary)
    }

    @Test
    fun matchesTheReactNativeTokensForEveryThemeLightAndDark() {
        for ((key, expected) in fixture) {
            val tk = tokens(colors(key))
            for ((scheme, tokens) in listOf("light" to tk.light, "dark" to tk.dark)) {
                val want = expected[scheme]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
                assertEquals("$key $scheme", want, tokens.asMap())
            }
            val gradient = expected["heroGradient"]!!.jsonArray.map { it.jsonPrimitive.content }
            assertEquals("$key hero", gradient, heroGradient(colors(key)))
        }
    }

    private val pairs: List<Triple<String, (Tokens) -> Pair<String, String>, Double>> = listOf(
        Triple("button text", { t -> t.onPrimary to t.primary }, 4.5),
        Triple("button text (pressed)", { t -> t.onPrimary to t.primaryHover }, 4.5),
        Triple("body text", { t -> t.text to t.bg }, 7.0),
        Triple("body text on cards", { t -> t.text to t.card }, 7.0),
        Triple("muted text", { t -> t.muted to t.bg }, 4.5),
        Triple("muted text on cards", { t -> t.muted to t.card }, 4.5),
        Triple("muted text on the surface band", { t -> t.muted to t.surface }, 4.5),
        Triple("links", { t -> t.link to t.card }, 4.5),
        Triple("links on soft tints (icons)", { t -> t.link to t.primarySoft }, 3.0),
        Triple("band text", { t -> t.bandText to t.bandBg }, 4.5),
        Triple("band muted text", { t -> t.bandMuted to t.bandBg }, 4.5),
        Triple("error text", { t -> t.dangerText to t.dangerSurface }, 4.5),
        Triple("waiting badge", { t -> t.waitText to t.waitBg }, 4.5),
        Triple("live badge", { t -> t.liveText to t.liveBg }, 4.5),
    )

    @Test
    fun keepsEveryTextReadableInEveryThemeLightAndDark() {
        for (theme in TestKit.catalog.themes) {
            val tk = tokens(theme.colors)
            for ((scheme, t) in listOf("light" to tk.light, "dark" to tk.dark)) {
                for ((what, pick, ratio) in pairs) {
                    val (fg, bg) = pick(t)
                    val value = contrast(fg, bg)
                    assertTrue("${theme.key} $scheme: $what $fg on $bg is ${"%.2f".format(value)}:1, needs $ratio:1", value >= ratio)
                }
            }
        }
    }

    @Test
    fun darkModeHasADarkBackgroundAndLightText() {
        for (theme in TestKit.catalog.themes) {
            val tk = tokens(theme.colors)
            assertEquals("#ffffff", tk.light.bg)
            assertTrue(contrast(tk.dark.bg, "#000000") < 2.5)
            assertEquals(tk.light.primary, tk.dark.primary)
        }
    }

    @Test
    fun givesTheBannerAReadableFallbackGradient() {
        for (theme in TestKit.catalog.themes) {
            val g = heroGradient(theme.colors)
            assertTrue(contrast("#ffffff", g[0]) >= 7)
            assertTrue(contrast("#ffffff", g[2]) >= 4.5)
        }
    }
}
