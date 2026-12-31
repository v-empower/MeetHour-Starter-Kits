// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.kit.Scheme
import io.meethour.starterkit.kit.hasBooking
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.H1
import io.meethour.starterkit.ui.IconTile
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Screen
import io.meethour.starterkit.platform.SystemBarIcons

@Composable
fun EndedScreen(who: String?, id: String?, token: String?) {
    val kit = LocalKit.current
    val u = kit.useCase
    val router = LocalRouter.current
    val host = who == "host"
    SystemBarIcons(darkBackground = kit.scheme == Scheme.Dark)
    KitScreen(top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 48.dp) {
        KitCard(gap = 14.dp) {
            IconTile("check", size = 52.dp, radius = 26.dp, iconSize = 26.dp)
            H1(kit.f(u.copy.visit.ended))
            Muted(
                if (host) "You left the ${u.session.noun}. ${u.guestLabel}s who are still in it can carry on until it ends."
                else "You can close the app, or book another ${u.session.noun}.",
            )
            if (host) {
                KitButton("Back to the dashboard", { router.dismissTo(Screen.Host) })
            } else {
                KitButton("Back to home", { router.dismissTo(Screen.Home) })
                if (!id.isNullOrEmpty()) KitButton("Rejoin", { router.replace(Screen.Visit(id, token)) }, variant = ButtonVariant.Ghost, icon = "video")
                if (hasBooking(u)) KitButton(kit.f(u.copy.cta), { router.replace(Screen.Book) }, variant = ButtonVariant.Ghost)
            }
        }
    }
}
