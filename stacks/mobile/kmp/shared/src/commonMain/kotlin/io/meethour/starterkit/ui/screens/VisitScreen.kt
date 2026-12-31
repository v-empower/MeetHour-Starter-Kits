// The guest's meeting: asks the kit API for a join token (POST /bookings/{id}/join) and opens it with the Meet Hour
// SDK. Not admitted (or not paid) yet: back to the waiting room. Leaving: the ended screen. Live shopping and
// fundraising have the shop next to the meeting (the bar's Shop / Give button), as on the web visit page.
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.visitModel
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.CenteredLoading
import io.meethour.starterkit.ui.JoinProblem
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.MeetingStage
import io.meethour.starterkit.ui.Screen

@Composable
fun VisitScreen(id: String, tokenParam: String?) {
    val kit = LocalKit.current
    val u = kit.useCase
    val router = LocalRouter.current
    var join by remember { mutableStateOf<Join?>(null) }
    var problem by remember { mutableStateOf<KitApiError?>(null) }
    var token by remember { mutableStateOf(tokenParam?.takeIf { it.isNotEmpty() }) }
    var attempt by remember { mutableIntStateOf(0) }
    var shop by remember { mutableStateOf(false) }

    LaunchedEffect(attempt) {
        problem = null
        val bookingToken = tokenParam?.takeIf { it.isNotEmpty() } ?: kit.model.store.getBookingToken(id)
        token = bookingToken
        try {
            join = kit.api.join(id, bookingToken)
        } catch (e: KitApiError) {
            // Not admitted yet, or a paid booking not paid yet: the waiting room (it has the payment step).
            if (e.code == "not_admitted" || e.code == "payment_required") router.replace(Screen.Waiting(id, bookingToken))
            else problem = e
        }
    }

    val p = problem
    val j = join
    when {
        p != null -> KitScreen(top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 24.dp) { JoinProblem(p, { attempt++ }) }
        j == null -> CenteredLoading("Getting your ${u.session.noun} ready…")
        else -> {
            val m = visitModel(u, kit.payments)
            Box(Modifier.fillMaxSize()) {
                MeetingStage(
                    j, title = m.title, leaveLabel = m.leave,
                    action = m.shopButton?.let { label -> label to { shop = true } },
                ) { router.replace(Screen.Ended("guest", id, token)) }
                if (shop && m.shopButton != null) ShopOverlay(m.shopButton) { shop = false }
            }
        }
    }
}

/** The shop over the meeting stage, with a way back to the meeting. */
@Composable
private fun ShopOverlay(title: String, onClose: () -> Unit) {
    val kit = LocalKit.current
    Box(Modifier.fillMaxSize().background(kit.t.bg)) {
        KitScreen(top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()) {
            KitButton("Back to the meeting", onClose, variant = ButtonVariant.Ghost, icon = "video")
            ShopPanel(title = title)
        }
    }
}
