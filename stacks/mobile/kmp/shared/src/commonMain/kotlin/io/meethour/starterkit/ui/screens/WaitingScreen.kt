// Waiting room: shows the booking, takes the payment of paid bookings, checks the guest in, and opens the meeting by
// itself when the host admits them (use cases with admit), or offers the Join button (the rest). Checks every 4 seconds
// while it is on screen (and at once when the app comes back from the payment page).
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isUnreachable
import io.meethour.starterkit.kit.BookingWithSession
import io.meethour.starterkit.kit.Outcome
import io.meethour.starterkit.kit.WaitingAction
import io.meethour.starterkit.kit.WaitingModel
import io.meethour.starterkit.kit.payCopy
import io.meethour.starterkit.kit.payOutcome
import io.meethour.starterkit.kit.waitingModel
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.ui.Badge
import io.meethour.starterkit.ui.BadgeTone
import io.meethour.starterkit.ui.Body
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.H1
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.KeyValue
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.LoadProblem
import io.meethour.starterkit.ui.Loading
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Polling
import io.meethour.starterkit.ui.Pulse
import io.meethour.starterkit.ui.Screen
import kotlinx.coroutines.launch

@Composable
fun WaitingScreen(id: String, tokenParam: String?) {
    val kit = LocalKit.current
    val u = kit.useCase
    val copy = u.copy.waiting
    val router = LocalRouter.current
    val scope = rememberCoroutineScope()
    // undefined (not read yet) = loading, "" = not on this device.
    var token by remember { mutableStateOf<String?>(tokenParam?.takeIf { it.isNotEmpty() }) }
    var tokenRead by remember { mutableStateOf(!tokenParam.isNullOrEmpty()) }
    var data by remember { mutableStateOf<BookingWithSession?>(null) }
    var error by remember { mutableStateOf<Throwable?>(null) }
    var actionError by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var paying by remember { mutableStateOf(false) }
    var checkoutOpened by remember { mutableStateOf(false) }
    var opened by remember { mutableStateOf(false) }

    LaunchedEffect(id) {
        if (!tokenRead) {
            token = run { kit.model.store.getBookingToken(id) }
            tokenRead = true
        }
    }

    fun openMeeting() {
        if (opened) return
        opened = true
        router.replace(Screen.Visit(id, token))
    }

    suspend fun refresh() {
        if (!tokenRead || token == null) return
        try {
            val d = kit.api.booking(id, token)
            data = d
            error = null
            // Admitted (and paid): straight in. Already joined once (back from the meeting): offer the button instead.
            if (u.admit && d.booking.status == "admitted" && d.booking.paymentStatus != "unpaid") openMeeting()
        } catch (e: KitApiError) {
            error = e
            if (e.status == 404) run { kit.model.store.forgetBooking(id) }
        }
    }

    Polling(4000, enabled = tokenRead && token != null) { refresh() }

    fun checkin() {
        actionError = ""
        busy = true
        scope.launch {
            try {
                kit.api.checkin(id, token)
                refresh()
            } catch (e: KitApiError) {
                actionError = e.message ?: ""
            } finally {
                busy = false
            }
        }
    }

    fun pay() {
        actionError = ""
        paying = true
        scope.launch {
            try {
                val r = kit.api.pay(id, token)
                val outcome = payOutcome(r.booking, r.checkoutUrl)
                if (outcome is Outcome.Checkout) {
                    // Stripe Checkout in the system browser; this screen refreshes when the app comes back.
                    if (kit.model.platform.openUrl(outcome.url)) checkoutOpened = true else actionError = "No browser to open the payment page."
                }
                refresh()
            } catch (e: KitApiError) {
                actionError = e.message ?: ""
            } finally {
                paying = false
            }
        }
    }

    val fill = { s: String? -> kit.f(s, mapOf("time" to (data?.session?.startsAt?.let { formatTime(it) } ?: ""), "title" to (data?.session?.title ?: ""))) }

    KitFrame(title = kit.f("Your {noun}")) {
        KitScreen {
            val err = error
            val d = data
            when {
                tokenRead && token == null -> KitCard {
                    H2("This ${u.session.noun} is not on this device")
                    Muted("Book again, or open the ${u.session.noun} on the device you booked it with.")
                    KitButton("Back to home", { router.dismissTo(Screen.Home) }, variant = ButtonVariant.Ghost)
                }
                err != null && d == null && err is KitApiError && err.status == 404 -> KitCard {
                    H2("This booking was not found")
                    Muted("It may have been removed on the kit server. You can book again.")
                    KitButton("Back to home", { router.dismissTo(Screen.Home) }, variant = ButtonVariant.Ghost)
                }
                err != null && d == null -> LoadProblem(err) { scope.launch { refresh() } }
                d == null -> Loading("Loading…")
                else -> {
                    val m = waitingModel(u, d.booking, d.session, kit.payments, kit.state.mode)
                    if (err != null && err.isUnreachable) KitAlert("The kit server stopped answering. Still trying…", error = true)
                    KitCard(gap = 12.dp) {
                        Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            H1(m.title)
                            if (m.action == WaitingAction.Pay) {
                                // Paid bookings (contract 1.1): pay first; joining answers 402 until it is paid.
                                PaymentStep(m, paying, checkoutOpened, ::pay) { scope.launch { refresh() } }
                            } else {
                                if (m.pulse) Pulse()
                                Muted(m.text)
                                if (m.live) Badge("Live now", BadgeTone.Live)
                                when (m.action) {
                                    WaitingAction.Open -> KitButton(m.button ?: "Join", { openMeeting() })
                                    WaitingAction.Wait -> m.badge?.let { Badge(it, BadgeTone.Wait) }
                                    else -> KitButton(m.button ?: "", { checkin() }, busy = busy)
                                }
                            }
                            // Demo mode schedules nothing ahead: the room is made at the first join (contract: Scheduling).
                            m.demoNote?.let { KitAlert(it) }
                            if (actionError.isNotEmpty()) KitAlert(actionError, error = true)
                        }
                    }
                    KitCard {
                        H2(d.session.title)
                        KeyValue(m.rows)
                        m.paymentBadge?.let { label ->
                            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Muted(payCopy(u).title, Modifier.width(72.dp), size = 14)
                                Badge(label, if (d.booking.paymentStatus == "unpaid") BadgeTone.Wait else BadgeTone.Live)
                            }
                        }
                        if (m.tips.isNotEmpty()) {
                            Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                for (tip in m.tips) Body("•  $tip", size = 15)
                            }
                        }
                        Muted("This ${u.session.noun} is saved on this device: open it again from the home screen.", size = 14)
                    }
                }
            }
        }
    }
}

/** The payment step of a paid booking (contract 1.1, the web kit's components/Payment.tsx): the amount, then Stripe
 *  Checkout in the browser or a test payment at once. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PaymentStep(m: WaitingModel, paying: Boolean, checkoutOpened: Boolean, onPay: () -> Unit, onRefresh: () -> Unit) {
    val kit = LocalKit.current
    val t = kit.t
    val pay = payCopy(kit.useCase)
    val shape = RoundedCornerShape(12.dp)
    FlowRow(
        Modifier.fillMaxWidth().background(t.surface, shape).border(1.dp, t.border, shape).padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Muted(pay.title)
        Text(m.amount ?: "", color = t.text, style = TextStyle(fontSize = 26.sp, fontWeight = FontWeight.Bold))
    }
    Muted(m.text)
    KitButton(if (paying && m.testNotice == null) pay.redirect else m.button ?: pay.title, onPay, busy = paying, icon = "credit-card")
    m.testNotice?.let { PayTestNote(it) }
    if (checkoutOpened) {
        Muted(pay.back, size = 14)
        KitButton("Refresh", onRefresh, variant = ButtonVariant.Ghost, icon = "refresh-cw")
    }
}
