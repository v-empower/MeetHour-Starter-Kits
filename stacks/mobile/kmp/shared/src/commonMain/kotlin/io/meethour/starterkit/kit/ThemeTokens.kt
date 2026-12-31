// Theme tokens (light and dark) from the dashboard theme palette: the same maths as the web kit (web/lib/theme.ts) and
// the React Native kit (src/theme.ts), so the app and the web pages look alike. Screens read them as LocalKit.t.
package io.meethour.starterkit.kit

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

enum class Scheme { Light, Dark }

fun hexToRgb(hex: String): DoubleArray {
    var h = hex.replace("#", "").trim()
    if (h.length == 3) h = h.map { "$it$it" }.joinToString("")
    // Like JavaScript's parseInt(h.slice(0, 6), 16): the leading hex digits, NaN (black) when there are none.
    val digits = h.take(6).takeWhile { it.isDigit() || it.lowercaseChar() in 'a'..'f' }
    if (digits.isEmpty()) return doubleArrayOf(0.0, 0.0, 0.0)
    val n = digits.toLong(16)
    return doubleArrayOf(((n shr 16) and 255).toDouble(), ((n shr 8) and 255).toDouble(), (n and 255).toDouble())
}

/** JavaScript's Math.round: halves go up. */
private fun jsRound(v: Double): Long = kotlin.math.floor(v + 0.5).toLong()

fun rgbToHex(rgb: DoubleArray): String =
    "#" + rgb.joinToString("") { v -> max(0L, min(255L, jsRound(v))).toString(16).padStart(2, '0') }

/** Mix colour a with b; amount 0 = a, 1 = b. */
fun mix(a: String, b: String, amount: Double): String {
    val x = hexToRgb(a)
    val y = hexToRgb(b)
    return rgbToHex(DoubleArray(3) { i -> x[i] + (y[i] - x[i]) * amount })
}

/** WCAG relative luminance. */
fun luminance(hex: String): Double {
    val c = hexToRgb(hex).map { v ->
        val s = v / 255
        if (s <= 0.03928) s / 12.92 else ((s + 0.055) / 1.055).pow(2.4)
    }
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

fun contrast(a: String, b: String): Double {
    val la = luminance(a)
    val lb = luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
}

/** Darken (towards black) until text on the colour reaches the contrast ratio. */
fun readableOn(color: String, text: String, ratio: Double = 4.5): String {
    var c = color
    var i = 0
    while (i < 20 && contrast(c, text) < ratio) {
        c = mix(c, "#000000", 0.08)
        i++
    }
    return c
}

/** Lighten (towards white) until the colour reaches the contrast ratio on a dark background. */
fun liftOn(color: String, background: String, ratio: Double = 4.5): String {
    var c = color
    var i = 0
    while (i < 20 && contrast(c, background) < ratio) {
        c = mix(c, "#ffffff", 0.1)
        i++
    }
    return c
}

/** The web kit's CSS variables (--primary, --on-primary ...), camelCased, as #rrggbb. */
data class Tokens(
    val primary: String, val primaryHover: String, val onPrimary: String, val accent: String, val brandDark: String, val link: String,
    val bg: String, val surface: String, val card: String, val text: String, val muted: String, val border: String,
    val bandBg: String, val bandText: String, val bandMuted: String,
    // What the web kit writes inline with color-mix(): soft tints, the hero kicker, alert and badge colours.
    val primarySoft: String, val kicker: String,
    val danger: String, val dangerSurface: String, val dangerText: String,
    val waitBg: String, val waitText: String, val waitBorder: String,
    val liveBg: String, val liveText: String, val liveBorder: String,
) {
    /** The tokens by their React Native / web names (tests compare them with the React Native kit's). */
    fun asMap(): Map<String, String> = mapOf(
        "primary" to primary, "primaryHover" to primaryHover, "onPrimary" to onPrimary, "accent" to accent,
        "brandDark" to brandDark, "link" to link, "bg" to bg, "surface" to surface, "card" to card, "text" to text,
        "muted" to muted, "border" to border, "bandBg" to bandBg, "bandText" to bandText, "bandMuted" to bandMuted,
        "primarySoft" to primarySoft, "kicker" to kicker, "danger" to danger, "dangerSurface" to dangerSurface,
        "dangerText" to dangerText, "waitBg" to waitBg, "waitText" to waitText, "waitBorder" to waitBorder,
        "liveBg" to liveBg, "liveText" to liveText, "liveBorder" to liveBorder,
    )
}

data class SchemeTokens(val light: Tokens, val dark: Tokens) {
    operator fun get(scheme: Scheme): Tokens = if (scheme == Scheme.Dark) dark else light
}

fun tokens(colors: ThemeColors): SchemeTokens {
    val primary = colors.primary
    val dark = colors.dark
    val accent = colors.accent
    val onPrimary = "#ffffff"
    val button = readableOn(primary, onPrimary, 4.5)
    val danger = "#dc2626"
    val light = Tokens(
        primary = button,
        primaryHover = readableOn(colors.primaryHover, onPrimary, 4.5),
        onPrimary = onPrimary,
        accent = accent,
        brandDark = dark,
        link = readableOn(primary, "#ffffff", 4.5),
        bg = "#ffffff",
        surface = mix(primary, "#ffffff", 0.94),
        card = "#ffffff",
        text = "#0f172a",
        muted = "#475569",
        border = mix(primary, "#e2e8f0", 0.8),
        bandBg = readableOn(dark, "#ffffff", 7.0),
        bandText = "#ffffff",
        bandMuted = mix(primary, "#ffffff", 0.82),
        primarySoft = mix("#ffffff", button, 0.12),
        kicker = mix("#ffffff", accent, 0.7),
        danger = danger,
        dangerSurface = mix("#ffffff", danger, 0.1),
        dangerText = "#991b1b",
        waitBg = "#fef3c7", waitText = "#78350f", waitBorder = "#fcd34d",
        liveBg = "#dcfce7", liveText = "#14532d", liveBorder = "#86efac",
    )
    val darkBg = mix(dark, "#000000", 0.55)
    val darkCard = mix(darkBg, "#ffffff", 0.08)
    val darkTokens = light.copy(
        // Same as the web; liftOn only steps in for a palette whose light primary would be too dim on the dark card.
        link = liftOn(mix(primary, "#ffffff", 0.45), darkCard, 4.5),
        bg = darkBg,
        surface = mix(darkBg, "#ffffff", 0.05),
        card = darkCard,
        text = "#e5e7eb",
        muted = "#a3adbb",
        border = mix(darkBg, "#ffffff", 0.16),
        bandBg = mix(darkBg, "#ffffff", 0.04),
        bandMuted = "#cbd5e1",
        primarySoft = mix(darkCard, button, 0.25),
        dangerSurface = mix(darkCard, danger, 0.18),
        dangerText = "#fecaca",
    )
    return SchemeTokens(light, darkTokens)
}

/** The hero's fallback when the theme photo cannot load: the theme's dark colour into its primary. */
fun heroGradient(colors: ThemeColors): List<String> =
    listOf(readableOn(colors.dark, "#ffffff", 7.0), mix(colors.dark, colors.primary, 0.55), readableOn(colors.primary, "#ffffff", 4.5))
