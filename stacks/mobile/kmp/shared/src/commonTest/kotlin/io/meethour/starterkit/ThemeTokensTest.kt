package io.meethour.starterkit

import io.meethour.starterkit.kit.Scheme
import io.meethour.starterkit.kit.ThemeColors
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
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The theme tokens match the React Native kit's exactly (fixtures/rn-theme-tokens.json: src/theme.ts tokens() and
 * heroGradient() for the 22 themes), and every text stays readable in every theme, light and dark.
 */
class ThemeTokensTest {
    private val fixture: Map<String, JsonObject> by lazy {
        Json.parseToJsonElement(readKitFile("shared/src/commonTest/fixtures/rn-theme-tokens.json")).jsonObject["themes"]!!.jsonObject.mapValues { it.value.jsonObject }
    }

    private fun colors(key: String): ThemeColors {
        val c = fixture.getValue(key)["colors"]!!.jsonObject
        return ThemeColors(
            primary = c["primary"]!!.jsonPrimitive.content, primaryHover = c["primary_hover"]!!.jsonPrimitive.content,
            dark = c["dark"]!!.jsonPrimitive.content, accent = c["accent"]!!.jsonPrimitive.content,
        )
    }

    @Test
    fun readsAndWritesHexColours() {
        assertEquals(listOf(15.0, 118.0, 110.0), hexToRgb("#0f766e").toList())
        assertEquals(listOf(255.0, 255.0, 255.0), hexToRgb("#fff").toList())
        assertEquals(listOf(0.0, 0.0, 0.0), hexToRgb("nope").toList())
        assertEquals("#0f766e", rgbToHex(doubleArrayOf(15.0, 118.0, 110.0)))
        assertEquals("#ff0080", rgbToHex(doubleArrayOf(300.0, -4.0, 127.6)))
    }

    @Test
    fun mixesAndMeasuresContrastLikeWcag() {
        assertEquals("#808080", mix("#000000", "#ffffff", 0.5))
        assertTrue(abs(contrast("#000000", "#ffffff") - 21.0) < 0.1)
        assertTrue(abs(contrast("#777777", "#777777") - 1.0) < 1e-5)
        assertTrue(contrast(readableOn("#fde047", "#ffffff"), "#ffffff") >= 4.5)
        assertTrue(contrast(liftOn("#1e3a8a", "#0b1020"), "#0b1020") >= 4.5)
    }

    @Test
    fun hasThe22ThemesOfTheCatalog() {
        assertEquals(22, fixture.size)
        assertEquals(22, TestKit.catalog.themes.size)
        for (t in TestKit.catalog.themes) assertEquals(fixture.getValue(t.key)["colors"]!!.jsonObject["primary"]!!.jsonPrimitive.content, t.colors.primary, t.key)
    }

    @Test
    fun matchesTheReactNativeTokensForEveryThemeLightAndDark() {
        for (key in fixture.keys) {
            val tk = tokens(colors(key))
            for (scheme in listOf("light", "dark")) {
                val want = fixture.getValue(key)[scheme]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
                val got = (if (scheme == "dark") tk[Scheme.Dark] else tk[Scheme.Light]).asMap()
                for ((name, value) in want) if (name in got) assertEquals(value, got[name], "$key $scheme $name")
            }
            val gradient = fixture.getValue(key)["heroGradient"]?.jsonArray?.map { it.jsonPrimitive.content }
            if (gradient != null) assertEquals(gradient, heroGradient(colors(key)), "$key hero")
        }
    }

    @Test
    fun keepsEveryTextReadableInEveryThemeLightAndDark() {
        for (key in TestKit.themes) {
            val tk = tokens(TestKit.kit(key, "telehealth").theme.colors)
            for (scheme in Scheme.entries) {
                for ((what, pair) in READABLE) {
                    val t = tk[scheme].asMap()
                    val value = contrast(t.getValue(pair.first), t.getValue(pair.second))
                    assertTrue(value >= pair.third, "$key $scheme: $what ${t[pair.first]} on ${t[pair.second]} is $value:1, needs ${pair.third}:1")
                }
            }
        }
    }

    @Test
    fun darkModeHasADarkBackgroundAndLightText() {
        for (key in TestKit.themes) {
            val tk = tokens(TestKit.kit(key, "telehealth").theme.colors)
            assertEquals("#ffffff", tk.light.bg)
            assertTrue(contrast(tk.dark.bg, "#000000") < 2.5, key)
            assertTrue(contrast(tk.dark.text, tk.dark.bg) >= 7, key)
        }
    }

    companion object {
        /** What must be readable on what, and how much (WCAG AA 4.5:1, body text AAA 7:1). */
        val READABLE: List<Pair<String, Triple<String, String, Double>>> = listOf(
            "button text" to Triple("onPrimary", "primary", 4.5),
            "body text" to Triple("text", "bg", 7.0),
            "muted text on cards" to Triple("muted", "card", 4.5),
            "links" to Triple("link", "card", 4.5),
            "band text" to Triple("bandText", "bandBg", 4.5),
            "waiting badge" to Triple("waitText", "waitBg", 4.5),
            "live badge" to Triple("liveText", "liveBg", 4.5),
        )
    }
}
