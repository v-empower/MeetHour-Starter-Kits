// The guest's meeting: asks the kit API for a join token (POST /bookings/{id}/join) and opens it with the Meet Hour
// SDK. Not admitted (or not paid) yet: back to the waiting room. Leaving: the ended screen.
package io.meethour.starterkit.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.CenteredLoading
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.JoinProblem
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.MeetingStage
import io.meethour.starterkit.ui.Routes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
fun VisitScreen(id: String, tokenParam: String?) {
    val kit = LocalKit.current
    val u = kit.useCase
    val router = LocalRouter.current
    var join by remember { mutableStateOf<Join?>(null) }
    var problem by remember { mutableStateOf<KitApiError?>(null) }
    var token by remember { mutableStateOf(tokenParam?.takeIf { it.isNotEmpty() }) }
    var attempt by remember { mutableIntStateOf(0) }

    LaunchedEffect(attempt) {
        problem = null
        val bookingToken = tokenParam?.takeIf { it.isNotEmpty() } ?: withContext(Dispatchers.IO) { kit.model.store.getBookingToken(id) }
        token = bookingToken
        try {
            join = kit.api.join(id, bookingToken)
        } catch (e: KitApiError) {
            // Not admitted yet, or a paid booking not paid yet: the waiting room (it has the payment step).
            if (e.code == "not_admitted" || e.code == "payment_required") router.replace(Routes.waiting(id, bookingToken))
            else problem = e
        }
    }

    val p = problem
    val j = join
    when {
        p != null -> KitScreen(top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 24.dp) { JoinProblem(p, { attempt++ }) }
        j == null -> CenteredLoading("Getting your ${u.session.noun} ready…")
        else -> {
            // Live shopping, fundraising: the shop next to the meeting, as on the web visit page (contract 1.1).
            val sells = (kit.state.payments?.mode ?: u.payment?.mode) == "products"
            MeetingStage(
                j, title = kit.f(u.copy.visit.title), leaveLabel = kit.f(u.copy.visit.leave),
                extra = if (sells) ({ KitButton(kit.f(u.copy.shop.title), { router.push(Routes.SHOP) }, variant = ButtonVariant.OnDark, icon = if (u.key == "fundraising") "heart" else "shopping-bag") }) else null,
            ) { router.replace(Routes.ended("guest", id, token)) }
        }
    }
}
