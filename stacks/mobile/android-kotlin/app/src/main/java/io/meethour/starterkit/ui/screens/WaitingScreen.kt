// Waiting room: shows the booking, takes the payment of paid bookings, checks the guest in, and opens the meeting by
// itself when the host admits them (use cases with admit), or offers the Join button (the rest). Checks every 4 seconds
// while it is on screen (and at once when the app comes back from the payment page).
package io.meethour.starterkit.ui.screens

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isUnreachable
import io.meethour.starterkit.kit.BookingWithSession
import io.meethour.starterkit.kit.formatMoney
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
import io.meethour.starterkit.ui.Routes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Opens a Stripe Checkout page (or any https page) in the system browser. */
fun openInBrowser(context: Context, url: String): Boolean = try {
    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE))
    true
} catch (e: ActivityNotFoundException) {
    false
}

@Composable
fun WaitingScreen(id: String, tokenParam: String?) {
    val kit = LocalKit.current
    val u = kit.useCase
    val copy = u.copy.waiting
    val router = LocalRouter.current
    val context = LocalContext.current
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
            token = withContext(Dispatchers.IO) { kit.model.store.getBookingToken(id) }
            tokenRead = true
        }
    }

    fun openMeeting() {
        if (opened) return
        opened = true
        router.replace(Routes.visit(id, token))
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
            if (e.status == 404) withContext(Dispatchers.IO) { kit.model.store.forgetBooking(id) }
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
                val url = r.checkoutUrl
                if (url != null && r.booking.paymentStatus != "paid") {
                    // Stripe Checkout in the system browser; this screen refreshes when the app comes back.
                    if (openInBrowser(context, url)) checkoutOpened = true else actionError = "No browser to open the payment page."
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
                    KitButton("Back to home", { router.dismissTo(Routes.HOME) }, variant = ButtonVariant.Ghost)
                }
                err != null && d == null && err is KitApiError && err.status == 404 -> KitCard {
                    H2("This booking was not found")
                    Muted("It may have been removed on the kit server. You can book again.")
                    KitButton("Back to home", { router.dismissTo(Routes.HOME) }, variant = ButtonVariant.Ghost)
                }
                err != null && d == null -> LoadProblem(err) { scope.launch { refresh() } }
                d == null -> Loading("Loading…")
                else -> {
                    val status = d.booking.status
                    val waiting = status == "waiting"
                    val admitted = status == "admitted" || status == "joined"
                    val unpaid = d.booking.paymentStatus == "unpaid"
                    if (err != null && err.isUnreachable) KitAlert("The kit server stopped answering. Still trying…", error = true)
                    KitCard(gap = 12.dp) {
                        Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (unpaid) {
                                // Paid bookings (contract 1.1): pay first; joining answers 402 until it is paid.
                                H1(fill(u.copy.book.done))
                                PaymentStep(d, paying, checkoutOpened, ::pay) { scope.launch { refresh() } }
                            } else if (u.admit) {
                                H1(fill(copy.title))
                                if (waiting) Pulse()
                                Muted(
                                    when {
                                        admitted -> if (status == "joined") "You joined this ${u.session.noun} earlier." else fill(copy.admitted)
                                        waiting -> fill(copy.text)
                                        else -> fill(u.copy.book.doneText)
                                    },
                                )
                                when {
                                    admitted -> KitButton(if (status == "joined") "Join again" else fill(copy.admitted), { openMeeting() })
                                    waiting -> Badge(fill(copy.title), BadgeTone.Wait)
                                    else -> KitButton(fill(copy.checkin), { checkin() }, busy = busy)
                                }
                            } else {
                                H1(fill(u.copy.book.done))
                                Muted(fill(u.copy.book.doneText))
                                if (d.session.status == "live") Badge("Live now", BadgeTone.Live)
                                KitButton(fill(copy.checkin), { openMeeting() })
                            }
                            // Demo mode schedules nothing ahead: the room is made at the first join (contract: Scheduling).
                            if (kit.state.mode == "demo" && u.copy.demo.booked.isNotEmpty()) PayTestNote(kit.f(u.copy.demo.booked))
                            if (actionError.isNotEmpty()) KitAlert(actionError, error = true)
                        }
                    }
                    KitCard {
                        H2(d.session.title)
                        KeyValue(listOf("When" to formatTime(d.session.startsAt), "Length" to "${d.session.durationMin} min", "Name" to d.booking.name))
                        if (d.booking.paymentStatus != "none") {
                            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Muted(kit.f(u.copy.pay.title), Modifier.width(72.dp), size = 14)
                                Badge(kit.f(if (unpaid) u.copy.pay.unpaid else u.copy.pay.paid), if (unpaid) BadgeTone.Wait else BadgeTone.Live)
                            }
                        }
                        if (copy.tips.isNotEmpty()) {
                            Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                for (tip in copy.tips) Body("•  $tip", size = 15)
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
private fun PaymentStep(d: BookingWithSession, paying: Boolean, checkoutOpened: Boolean, onPay: () -> Unit, onRefresh: () -> Unit) {
    val kit = LocalKit.current
    val t = kit.t
    val pay = kit.useCase.copy.pay
    val money = formatMoney(d.booking.amount ?: kit.state.payments?.price ?: kit.useCase.payment?.price ?: 0, d.booking.currency ?: kit.state.payments?.currency ?: kit.useCase.payment?.currency)
    val test = testPayments()
    val shape = RoundedCornerShape(12.dp)
    FlowRow(
        Modifier.fillMaxWidth().background(t.surface, shape).border(1.dp, t.border, shape).padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Muted(kit.f(pay.title))
        Text(money, color = t.text, style = TextStyle(fontSize = 26.sp, fontWeight = FontWeight.Bold))
    }
    Muted(kit.f(pay.required))
    KitButton(if (paying && !test) kit.f(pay.redirect) else kit.f(pay.button, mapOf("amount" to money)), onPay, busy = paying, icon = "credit-card")
    if (test) PayTestNote(kit.f(pay.test))
    if (checkoutOpened) {
        Muted(kit.f(pay.back), size = 14)
        KitButton("Refresh", onRefresh, variant = ButtonVariant.Ghost, icon = "refresh-cw")
    }
}
