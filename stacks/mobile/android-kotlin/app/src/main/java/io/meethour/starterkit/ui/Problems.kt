// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, it is too early to join, a Meet Hour plan is missing, the meeting could not open.
package io.meethour.starterkit.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isUnreachable
import io.meethour.starterkit.kit.parseInstant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

@Composable
private fun Panel(icon: String, title: String, actions: @Composable ColumnScope.() -> Unit, content: @Composable ColumnScope.() -> Unit) {
    KitCard(gap = 12.dp) {
        Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            IconTile(icon)
            H2(title)
            content()
        }
        Column(Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = actions)
    }
}

/** The kit server did not answer: shows the URL the app tried and how to point it elsewhere. */
@Composable
fun ServerUnreachable(error: KitApiError?, onRetry: (() -> Unit)?) {
    val kit = LocalKit.current
    val tried = error?.url?.takeIf { it.isNotEmpty() } ?: kit.apiBase
    Panel(
        icon = "wifi-off",
        title = "Can't reach the kit server",
        actions = { if (onRetry != null) KitButton("Try again", onRetry, icon = "refresh-cw") },
    ) {
        Muted("The app tried:")
        Mono(tried)
        Muted(
            "Start the kit's web app (it serves the kit API), then try again. On a phone, set \"apiUrl\" in mobile/kit.config.json " +
                "to your computer's address and the web app's port, for example http://192.168.1.20:3000, and build the app again.",
        )
        if (!kit.state.fromServer) {
            Muted("Until it answers, the app shows the theme and texts packaged in it; the kit server's own (.env) win once it is reachable.")
        }
    }
}

/** 503 demo_unavailable: the kit runs in demo mode and Meet Hour's demo meetings are switched off. */
@Composable
fun DemoUnavailable(message: String?, backToHost: Boolean = false) {
    val router = LocalRouter.current
    Panel(
        icon = "video-off",
        title = "Demo meetings are not available right now",
        actions = {
            KitButton(if (backToHost) "Back to the dashboard" else "Back to home", { router.dismissTo(if (backToHost) Routes.HOST else Routes.HOME) }, variant = ButtonVariant.Ghost)
        },
    ) {
        if (!message.isNullOrEmpty()) Muted(message)
        Body(
            "Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit server's .env (Meet " +
                "Hour dashboard › Developers) and restart it. Everything else in this kit works the same.",
        )
    }
}

/** "10:30" in the device's time and locale. */
fun localClock(iso: String?): String? {
    val instant = parseInstant(iso) ?: return null
    return DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).format(instant.atZone(ZoneId.systemDefault()))
}

/** Any error from joining a meeting, with the right panel for it. */
@Composable
fun JoinProblem(error: KitApiError, onRetry: (() -> Unit)?, backToHost: Boolean = false) {
    if (error.code == "network" || error.code == "timeout") return ServerUnreachable(error, onRetry)
    if (error.code == "demo_unavailable") return DemoUnavailable(error.message, backToHost)
    val router = LocalRouter.current
    val early = error.code == "too_early"
    val title = when (error.code) {
        "too_early" -> "It is a little early"
        "ended" -> "This has ended"
        "plan_required" -> "A Meet Hour plan is needed"
        else -> "The meeting could not open"
    }
    Panel(
        icon = when (error.code) { "too_early" -> "clock"; "plan_required" -> "award"; else -> "alert-triangle" },
        title = title,
        actions = {
            if (onRetry != null) KitButton("Try again", onRetry, icon = "refresh-cw")
            KitButton(if (backToHost) "Back to the dashboard" else "Back to home", { router.dismissTo(if (backToHost) Routes.HOST else Routes.HOME) }, variant = ButtonVariant.Ghost)
        },
    ) {
        Muted(error.message ?: "")
        val startsAt = if (early) localClock(error.field("startsAt")) else null
        if (startsAt != null) Body("Come back a few minutes before $startsAt.")
    }
}

/** A load error on a regular screen: the unreachable panel for network failures, the message otherwise. */
@Composable
fun LoadProblem(error: Throwable, onRetry: (() -> Unit)?) {
    if (error.isUnreachable) return ServerUnreachable(error as KitApiError, onRetry)
    Panel(
        icon = "alert-triangle",
        title = "Something went wrong",
        actions = { if (onRetry != null) KitButton("Try again", onRetry, icon = "refresh-cw") },
    ) { Muted(error.message ?: error.toString()) }
}
