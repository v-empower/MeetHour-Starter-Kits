// The kit for every screen: theme tokens as Compose colours (light or dark with the system), the texts of the use case
// and the kit API. Screens read it with LocalKit.current (the React Native kit's useKit()).
package io.meethour.starterkit.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import io.meethour.starterkit.api.KitApi
import io.meethour.starterkit.kit.KitPayments
import io.meethour.starterkit.kit.Scheme
import io.meethour.starterkit.kit.Theme
import io.meethour.starterkit.kit.Tokens
import io.meethour.starterkit.kit.UseCase
import io.meethour.starterkit.kit.makeFill
import io.meethour.starterkit.kit.mix
import io.meethour.starterkit.storage.KitStore
import io.meethour.starterkit.kit.tokens

/** "#0f766e" → Color. */
fun hex(value: String): Color {
    val h = value.removePrefix("#")
    val n = h.take(6).toLongOrNull(16) ?: 0L
    return Color(0xFF000000 or n)
}

/** The tokens as colours. */
class Palette(val tk: Tokens) {
    val primary = hex(tk.primary)
    val primaryHover = hex(tk.primaryHover)
    val onPrimary = hex(tk.onPrimary)
    val accent = hex(tk.accent)
    val brandDark = hex(tk.brandDark)
    val link = hex(tk.link)
    val bg = hex(tk.bg)
    val surface = hex(tk.surface)
    val card = hex(tk.card)
    val text = hex(tk.text)
    val muted = hex(tk.muted)
    val border = hex(tk.border)
    val bandBg = hex(tk.bandBg)
    val bandText = hex(tk.bandText)
    val bandMuted = hex(tk.bandMuted)
    val primarySoft = hex(tk.primarySoft)
    val kicker = hex(tk.kicker)
    val danger = hex(tk.danger)
    val dangerSurface = hex(tk.dangerSurface)
    val dangerText = hex(tk.dangerText)
    val waitBg = hex(tk.waitBg)
    val waitText = hex(tk.waitText)
    val waitBorder = hex(tk.waitBorder)
    val liveBg = hex(tk.liveBg)
    val liveText = hex(tk.liveText)
    val liveBorder = hex(tk.liveBorder)
    // The web kit's .badge.plan: the accent colour mixed into the card and the border.
    val planBg = hex(mix(tk.card, tk.accent, 0.16))
    val planBorder = hex(mix(tk.border, tk.accent, 0.45))
}

/** Everything a screen needs from the kit. */
class KitUi(val state: KitState, val model: KitModel, val scheme: Scheme, val t: Palette) {
    val theme: Theme get() = state.kit.theme
    val useCase: UseCase get() = state.kit.useCase
    val appName: String get() = state.kit.appName
    val api: KitApi get() = model.api
    val apiBase: String get() = model.apiBase
    val payments: KitPayments? get() = state.payments
    val store: KitStore get() = model.store
    private val fill = makeFill(state.kit.useCase)

    /** A use case text with {noun}, {host} ... filled in (and the extra words given). */
    fun f(text: String?, extra: Map<String, Any> = emptyMap()): String = fill(text, extra)
}

val LocalKit = compositionLocalOf<KitUi> { error("LocalKit needs KitTheme { }.") }

@Composable
fun KitTheme(model: KitModel, dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val scheme = if (dark) Scheme.Dark else Scheme.Light
    val state = model.state
    val schemeTokens = remember(state.kit.theme.colors) { tokens(state.kit.theme.colors) }
    val palette = remember(schemeTokens, scheme) { Palette(schemeTokens[scheme]) }
    val ui = KitUi(state, model, scheme, palette)
    val colors = if (scheme == Scheme.Dark) {
        darkColorScheme(
            primary = palette.primary, onPrimary = palette.onPrimary, background = palette.bg, onBackground = palette.text,
            surface = palette.bg, onSurface = palette.text, surfaceVariant = palette.surface, onSurfaceVariant = palette.muted,
            outline = palette.border, error = palette.danger,
        )
    } else {
        lightColorScheme(
            primary = palette.primary, onPrimary = palette.onPrimary, background = palette.bg, onBackground = palette.text,
            surface = palette.bg, onSurface = palette.text, surfaceVariant = palette.surface, onSurfaceVariant = palette.muted,
            outline = palette.border, error = palette.danger,
        )
    }
    CompositionLocalProvider(LocalKit provides ui) {
        MaterialTheme(colorScheme = colors, content = content)
    }
}
