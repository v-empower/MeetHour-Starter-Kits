// Booking: free times (one-to-one), a timetable with seats (classes, webinars) or straight into the queue (support).
package io.meethour.starterkit.ui.screens

import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isUnreachable
import io.meethour.starterkit.kit.Session
import io.meethour.starterkit.kit.Slot
import io.meethour.starterkit.kit.formatClock
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.kit.nextWeekdays
import io.meethour.starterkit.kit.paidBookings
import io.meethour.starterkit.kit.ymd
import io.meethour.starterkit.storage.SavedBooking
import io.meethour.starterkit.ui.Badge
import io.meethour.starterkit.ui.BadgeTone
import io.meethour.starterkit.ui.Chip
import io.meethour.starterkit.ui.Field
import io.meethour.starterkit.ui.H2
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
import io.meethour.starterkit.ui.Routes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")

/** "Mon" and "30 Dec" (or "Dec 30", by locale) for the day chips. */
fun dayLabels(d: LocalDate): Pair<String, String> {
    val locale = Locale.getDefault()
    val weekday = DateTimeFormatter.ofPattern("EEE", locale).format(d)
    val day = DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, "dMMM"), locale).format(d)
    return weekday to day
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BookScreen() {
    val kit = LocalKit.current
    val t = kit.t
    val u = kit.useCase
    val copy = u.copy.book
    val flow = u.flow
    val router = LocalRouter.current
    val scope = rememberCoroutineScope()
    val days = remember { nextWeekdays(7) }
    val deviceZone = remember { ZoneId.systemDefault().id }
    var day by remember { mutableStateOf(ymd(days[0])) }
    var slots by remember { mutableStateOf<List<Slot>?>(null) }
    var timezone by remember { mutableStateOf<String?>(null) }
    var sessions by remember { mutableStateOf<List<Session>?>(null) }
    var pick by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var loadError by remember { mutableStateOf<Throwable?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }

    // The flow can change under an open screen when the kit server's use case changes (KIT_USE_CASE): load again.
    LaunchedEffect(day, reload, flow) {
        loadError = null
        try {
            if (flow == "one_to_one") {
                slots = null
                val r = kit.api.slots(day)
                slots = r.slots
                timezone = r.timezone
            } else if (flow == "group" || flow == "webinar") {
                val list = kit.api.sessions()
                sessions = list
                if (pick.isEmpty()) pick = list.firstOrNull { it.seatsLeft > 0 }?.id ?: ""
            }
        } catch (e: KitApiError) {
            loadError = e
        }
    }

    fun submit() {
        error = ""
        if (flow != "queue" && pick.isEmpty()) {
            error = if (flow == "one_to_one") "Please pick a time." else "Please pick a session."
            return
        }
        if (name.isBlank()) { error = "Please enter your name."; return }
        if ((flow != "queue" || email.isNotBlank()) && !EMAIL.matches(email.trim())) { error = "Please enter a valid e-mail address."; return }
        busy = true
        scope.launch {
            try {
                val r = kit.api.book(
                    name = name.trim(), email = email.trim(), notes = notes.trim(),
                    startsAt = if (flow == "one_to_one") pick else null,
                    sessionId = if (flow == "group" || flow == "webinar") pick else null,
                )
                withContext(Dispatchers.IO) {
                    kit.model.store.saveBooking(SavedBooking(r.booking.id, r.session.title, r.session.startsAt, r.session.durationMin), r.guestToken)
                }
                router.replace(Routes.waiting(r.booking.id, r.guestToken))
            } catch (e: KitApiError) {
                busy = false
                if (e.isUnreachable) loadError = e else error = e.message ?: ""
                // A taken slot or a full session: show the fresh picture.
                if (e.code == "taken" || e.code == "full") reload++
            }
        }
    }

    val title = kit.f(if (flow == "queue") u.copy.cta else copy.title)
    KitFrame(title = title) {
        KitScreen {
            // The screen title is in the header (the use case's booking title).
            Muted(kit.f(copy.intro))
            loadError?.let { LoadProblem(it) { reload++ } }
            if (flow == "one_to_one") {
                KitCard {
                    H2(kit.f(copy.slots))
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (d in days) {
                            val (weekday, label) = dayLabels(d)
                            Chip(label, { day = ymd(d); pick = "" }, sub = weekday, selected = day == ymd(d), minWidth = 76.dp)
                        }
                    }
                    val list = slots
                    when {
                        list == null -> if (loadError == null) Loading("Loading…")
                        list.isEmpty() -> Muted(kit.f(copy.noSlots))
                        else -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (s in list) {
                                val clock = formatClock(s.startsAt)
                                Chip(
                                    clock, { pick = s.startsAt }, selected = pick == s.startsAt, disabled = !s.available, strike = !s.available,
                                    minWidth = 84.dp, description = clock + if (s.available) "" else ", taken",
                                )
                            }
                        }
                    }
                    val zoneNote = if (timezone != null && timezone != deviceZone) " The ${u.hostLabel.lowercase()} works in $timezone." else ""
                    Muted("Times in your time zone ($deviceZone).$zoneNote", size = 14)
                }
            } else if (flow == "group" || flow == "webinar") {
                KitCard {
                    H2(kit.f(u.session.nounPlural))
                    val list = sessions
                    when {
                        list == null -> if (loadError == null) Loading("Loading…")
                        list.isEmpty() -> Muted("Nothing scheduled yet.")
                        else -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            for (s in list) SessionOption(s, pick == s.id) { pick = s.id }
                        }
                    }
                }
            }
            KitCard {
                if (error.isNotEmpty()) KitAlert(error, error = true)
                if (paidBookings(u)) {
                    // Paid bookings (contract 1.1): the price, paid in the next step.
                    val payment = kit.state.payments
                    val amount = payment?.price ?: u.payment?.price ?: 0
                    val currency = payment?.currency ?: u.payment?.currency
                    val label = payment?.label?.takeIf { it.isNotEmpty() } ?: u.payment?.label?.takeIf { it.isNotEmpty() } ?: kit.f(u.copy.pay.title)
                    Muted("$label: ${formatMoney(amount, currency)}", size = 14)
                }
                Field(kit.f(copy.name), name, { name = it }, maxLength = 60)
                Field(kit.f(copy.email), email, { email = it }, keyboardType = KeyboardType.Email)
                if (!copy.notes.isNullOrEmpty()) Field(kit.f(copy.notes), notes, { notes = it }, multiline = true, maxLength = 500, imeAction = ImeAction.Default)
                KitButton(if (busy) "Please wait…" else kit.f(copy.submit), { submit() }, busy = busy)
            }
        }
    }
}

@Composable
private fun SessionOption(s: Session, selected: Boolean, onPick: () -> Unit) {
    val kit = LocalKit.current
    val t = kit.t
    val copy = kit.useCase.copy.book
    val seats = if (s.seatsLeft > 0) kit.f(copy.seats ?: "{count} seats left", mapOf("count" to s.seatsLeft)) else kit.f(copy.full ?: "Full")
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .alpha(if (s.seatsLeft > 0) 1f else 0.55f)
            .clip(shape)
            .background(if (selected) t.primarySoft else t.card)
            .border(if (selected) 2.dp else 1.dp, if (selected) t.primary else t.border, shape)
            .clickable(enabled = s.seatsLeft > 0, role = Role.RadioButton, onClick = onPick)
            .semantics(mergeDescendants = true) {
                this.selected = selected
                contentDescription = "${s.title}, ${formatTime(s.startsAt)}, ${s.durationMin} minutes, $seats"
            }
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f).widthIn(min = 160.dp)) {
            Text(s.title, color = t.text, style = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold))
            Text("${formatTime(s.startsAt)} · ${s.durationMin} min", color = t.muted, style = TextStyle(fontSize = 14.sp))
        }
        Badge(
            if (s.status == "live") "Live · $seats" else seats,
            if (s.status == "live") BadgeTone.Live else if (s.seatsLeft > 0) BadgeTone.Neutral else BadgeTone.Wait,
        )
    }
}
