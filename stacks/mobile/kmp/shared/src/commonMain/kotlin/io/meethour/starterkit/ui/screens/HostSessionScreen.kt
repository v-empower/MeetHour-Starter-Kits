// The host's side of a session: joins as moderator (admits from the lobby, can end the meeting for everyone), or, on
// use cases with a silent observer (quality review), watches without being shown.
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.observeModel
import io.meethour.starterkit.ui.CenteredLoading
import io.meethour.starterkit.ui.JoinProblem
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.MeetingStage
import io.meethour.starterkit.ui.Screen

@Composable
fun HostSessionScreen(id: String, observe: Boolean) {
    val kit = LocalKit.current
    val u = kit.useCase
    val router = LocalRouter.current
    val code = kit.state.hostCode
    var join by remember { mutableStateOf<Join?>(null) }
    var problem by remember { mutableStateOf<KitApiError?>(null) }
    var attempt by remember { mutableIntStateOf(0) }

    LaunchedEffect(attempt, kit.state.hostCodeLoaded) {
        if (!kit.state.hostCodeLoaded) return@LaunchedEffect
        problem = null
        if (code == null) {
            router.dismissTo(Screen.Host)
            return@LaunchedEffect
        }
        try {
            join = if (observe) kit.api.host.observe(code, id) else kit.api.host.join(code, id, u.hostLabel)
        } catch (e: KitApiError) {
            if (e.isHostAuth) {
                kit.model.signOut()
                router.dismissTo(Screen.Host)
            } else {
                problem = e
            }
        }
    }

    val p = problem
    val j = join
    when {
        p != null -> KitScreen(top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 24.dp) { JoinProblem(p, { attempt++ }, backToHost = true) }
        j == null -> CenteredLoading("Starting…")
        else -> if (observe) {
            // Quality review: the read-only (ghost) toolbar comes with the token; microphone and camera start off.
            val m = observeModel(u, j)
            MeetingStage(j, title = m.title, leaveLabel = "Leave", note = m.notice, options = m.options) { router.replace(Screen.Ended("host")) }
        } else {
            MeetingStage(j, title = "${u.hostLabel} view", leaveLabel = "Leave") { router.replace(Screen.Ended("host")) }
        }
    }
}
