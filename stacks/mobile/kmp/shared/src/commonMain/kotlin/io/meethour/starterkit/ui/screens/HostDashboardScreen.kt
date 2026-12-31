// Host dashboard: sign in with the host code (kept on the device, encrypted), see who is waiting and admit them, start a
// session as host (moderator) or observe it silently (quality review), add sessions (classes, webinars), and open the
// meeting settings, webhooks, contacts, recordings and orders. Refreshes every 5 seconds while it is on screen.
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.api.isUnreachable
import io.meethour.starterkit.kit.Overview
import io.meethour.starterkit.kit.dayLabels
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.kit.hostModel
import io.meethour.starterkit.kit.HostModel
import io.meethour.starterkit.kit.nowMillis
import io.meethour.starterkit.kit.nextDays
import io.meethour.starterkit.kit.sellsProducts
import io.meethour.starterkit.kit.ymd
import io.meethour.starterkit.ui.Badge
import io.meethour.starterkit.ui.BadgeTone
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.Chip
import io.meethour.starterkit.ui.Field
import io.meethour.starterkit.ui.H1
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.IconTile
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitIcon
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.ListRow
import io.meethour.starterkit.ui.LoadProblem
import io.meethour.starterkit.ui.Loading
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Polling
import io.meethour.starterkit.ui.Screen
import io.meethour.starterkit.ui.ServerState
import io.meethour.starterkit.ui.Stepper
import io.meethour.starterkit.ui.Tone
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Clock

@Composable
fun HostDashboardScreen() {
    val kit = LocalKit.current
    val code = kit.state.hostCode
    var signedOutNotice by remember { mutableStateOf<String?>(null) }
    KitFrame(
        title = hostModel(kit.useCase, kit.payments, kit.state.mode).title,
        actions = { if (code != null) KitButton("Sign out", { kit.model.signOut() }, variant = ButtonVariant.Ghost, small = true) },
    ) {
        when {
            !kit.state.hostCodeLoaded -> KitScreen { Loading("Loading…") }
            code == null -> SignIn(signedOutNotice)
            else -> Dashboard(code) { signedOutNotice = "The host code changed on the kit server. Please sign in again." }
        }
    }
}

@Composable
private fun SignIn(notice: String?) {
    val kit = LocalKit.current
    val u = kit.useCase
    val hint = kit.state.hostCodeHint
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf(hint ?: "") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    // Demo mode: the kit server tells the code ("demo"); fill it in when its answer comes after this screen opened.
    LaunchedEffect(hint) { if (hint != null && code.isEmpty()) code = hint }
    fun submit() {
        if (code.isBlank() || busy) return
        error = ""
        busy = true
        scope.launch {
            try {
                kit.model.signIn(code)
            } catch (e: KitApiError) {
                error = if (e.isHostAuth) "That host code is not right." else e.message ?: ""
                busy = false
            }
        }
    }
    KitScreen {
        if (kit.state.server == ServerState.Unreachable) kit.state.serverError?.let { LoadProblem(it) { kit.model.refreshServer() } }
        KitCard {
            H1(hostModel(u, kit.payments, kit.state.mode).title)
            Muted("Enter the host code (HOST_ACCESS_CODE in the kit server's .env).${if (hint != null) " In demo mode it is \"$hint\"." else ""}")
            if (notice != null) KitAlert(notice)
            if (error.isNotEmpty()) KitAlert(error, error = true)
            Field("Host code", code, { code = it }, password = true, imeAction = ImeAction.Go, onSubmit = { submit() })
            KitButton("Sign in", { submit() }, busy = busy, disabled = code.isBlank())
        }
    }
}

@Composable
private fun Dashboard(code: String, onSignedOut: () -> Unit) {
    val kit = LocalKit.current
    val u = kit.useCase
    val router = LocalRouter.current
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<Overview?>(null) }
    var error by remember { mutableStateOf<Throwable?>(null) }
    var actionError by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }

    suspend fun load() {
        try {
            data = kit.api.host.overview(code)
            error = null
        } catch (e: KitApiError) {
            if (e.isHostAuth) {
                onSignedOut()
                kit.model.signOut()
            } else {
                error = e
            }
        }
    }

    Polling(5000) { load() }
    LaunchedEffect(reload) { if (reload > 0) load() }

    fun act(done: String?, fn: suspend () -> Unit) {
        actionError = ""
        note = ""
        scope.launch {
            try {
                fn()
                if (done != null) note = done
                load()
            } catch (e: KitApiError) {
                actionError = e.message ?: ""
            }
        }
    }

    val d = data
    val err = error
    val m = hostModel(u, kit.payments, d?.mode ?: kit.state.mode)
    KitScreen {
        when {
            err != null && d == null -> LoadProblem(err) { reload++ }
            d == null -> Loading("Loading…")
            else -> {
                val canAdd = m.canAdd
                val start = { sessionId: String -> router.push(Screen.HostSession(sessionId)) }
                val observe = { sessionId: String -> router.push(Screen.HostSession(sessionId, observe = true)) }
                PlanLine(m)
                if (err != null && err.isUnreachable) KitAlert("The kit server stopped answering. Still trying…", error = true)
                if (actionError.isNotEmpty()) KitAlert(actionError, error = true)
                if (note.isNotEmpty()) KitAlert(note)

                if (m.showWaiting(d.waiting.size)) {
                    KitCard {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            H2(m.waitingTitle)
                            Badge("${d.waiting.size}", BadgeTone.Wait)
                        }
                        if (d.waiting.isEmpty()) Muted("Nobody is waiting.")
                        for ((booking, session) in d.waiting) {
                            ListRow(
                                title = booking.name,
                                subtitle = "${session.title} · ${formatTime(session.startsAt)}${if (booking.notes.isNotEmpty()) "\n${booking.notes}" else ""}",
                            ) {
                                KitButton(m.admit, { act("${booking.name} can join now.") { kit.api.host.admit(code, booking.id) } }, small = true)
                                KitButton(m.join, { start(session.id) }, small = true, variant = ButtonVariant.Ghost)
                            }
                        }
                    }
                }

                KitCard {
                    H2(m.upcomingTitle)
                    if (d.upcoming.isEmpty()) Muted(m.empty)
                    for ((session, bookings) in d.upcoming) {
                        val who = if (bookings.isNotEmpty()) {
                            bookings.joinToString(", ") { b -> m.guestLine(b) }
                        } else "No ${u.guestLabel.lowercase()}s yet"
                        ListRow(title = session.title, subtitle = "${formatTime(session.startsAt)} · ${session.durationMin} min · $who") {
                            if (session.status == "live") Badge("Live", BadgeTone.Live)
                            // Live mode schedules the Meet Hour meeting as soon as it is booked or created.
                            m.scheduled(session)?.let { Badge(it) }
                            KitButton(m.join, { start(session.id) }, small = true)
                            // Quality review: watch the call without being shown (contract 1.1 silent observer).
                            m.observeButton?.let { label -> KitButton(label, { observe(session.id) }, small = true, variant = ButtonVariant.Ghost, icon = "eye") }
                        }
                    }
                }

                if (canAdd) {
                    NewSession(code) { title -> act("$title added.") { } }
                } else {
                    KitCard(tone = Tone.Surface) {
                        H2("Share your booking page")
                        Muted("${u.guestLabel}s book in this app or on the web page (/book). You see them here as soon as they book${if (u.admit) " or check in" else ""}.")
                    }
                }

                KitCard {
                    H2("More")
                    NavRow("sliders", "Meeting settings", "Toolbar, colours, joining and video: on the web dashboard") {
                        if (!kit.model.platform.openUrl("${kit.apiBase}/host")) actionError = "No browser to open ${kit.apiBase}/host."
                    }
                    NavRow("zap", "Webhooks", if (d.events.isNotEmpty()) "${d.events.size} recent events" else "No events yet") { router.push(Screen.HostWebhooks) }
                    NavRow("users", "Contacts", "Your Meet Hour contacts") { router.push(Screen.HostContacts) }
                    if ("recordings" in u.pages) NavRow("film", "Recordings", "Recorded meetings") { router.push(Screen.HostRecordings) }
                    m.ordersTitle?.let { ordersTitle ->
                        NavRow("shopping-bag", ordersTitle, if (d.orders.isNotEmpty()) "${d.orders.size} recent orders" else m.ordersEmpty) {
                            router.push(Screen.HostOrders)
                        }
                    }
                    NavRow("server", "Kit server", kit.api.baseUrl) { router.push(Screen.Settings) }
                }
                Muted("Signed in on this device. Kit server: ${kit.api.baseUrl}", size = 13)
            }
        }
    }
}

/** Demo or live, and the plan badge of use cases that need the Meet Hour Webinar plan in live mode (contract 1.1). */
@Composable
private fun PlanLine(m: HostModel) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        m.planBadge?.let { Badge(it, BadgeTone.Plan) }
        Muted(m.modeLine)
    }
}

@Composable
private fun NavRow(icon: String, title: String, subtitle: String, onClick: () -> Unit) {
    val t = LocalKit.current.t
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(t.card)
            .border(1.dp, t.border, shape)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = "$title. $subtitle" }
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconTile(icon, size = 38.dp, radius = 10.dp, iconSize = 18.dp)
        Column(Modifier.weight(1f)) {
            Text(title, color = t.text, style = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold))
            Text(subtitle, color = t.muted, style = TextStyle(fontSize = 14.sp))
        }
        KitIcon("chevron-right", color = t.muted)
    }
}

/** Add a class or webinar: title, day, time, length and seats. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NewSession(code: String, onAdded: (String) -> Unit) {
    val kit = LocalKit.current
    val u = kit.useCase
    val t = kit.t
    val scope = rememberCoroutineScope()
    val days = remember { nextDays(14) }
    val nextHour = remember { Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()).hour + 1 }
    var title by remember { mutableStateOf("") }
    var day by remember { mutableStateOf(ymd(days[if (nextHour >= 21) 1 else 0])) }
    var minutes by remember { mutableIntStateOf(nextHour.coerceIn(8, 20) * 60) }
    var duration by remember { mutableIntStateOf(u.session.durationMin) }
    var seats by remember { mutableStateOf(u.session.capacity.toString()) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val clock = "${(minutes / 60).toString().padStart(2, '0')}:${(minutes % 60).toString().padStart(2, '0')}"

    fun add() {
        error = ""
        val date = days.first { ymd(it) == day }
        val startsAt = LocalDateTime(date, LocalTime(minutes / 60, minutes % 60)).toInstant(TimeZone.currentSystemDefault())
        if (title.isBlank()) { error = "Enter a title."; return }
        if (startsAt.toEpochMilliseconds() < nowMillis()) { error = "Pick a start time in the future."; return }
        busy = true
        scope.launch {
            try {
                kit.api.host.createSession(code, title.trim(), startsAt.toString(), duration, (seats.toIntOrNull() ?: 1).coerceAtLeast(1))
                onAdded(title.trim())
                title = ""
            } catch (e: KitApiError) {
                error = e.message ?: ""
            } finally {
                busy = false
            }
        }
    }

    KitCard {
        H2("New ${u.session.noun}")
        if (error.isNotEmpty()) KitAlert(error, error = true)
        Field("Title", title, { title = it }, maxLength = 120)
        Text("Day", color = t.text, style = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (d in days) {
                val (weekday, label) = dayLabels(d)
                Chip(label, { day = ymd(d) }, sub = weekday, selected = day == ymd(d), minWidth = 70.dp)
            }
        }
        Stepper("Starts at", minutes, { minutes = it }, display = clock, step = 15, min = 0, max = 23 * 60 + 45)
        Stepper("Length (minutes)", duration, { duration = it }, step = 15, min = 15, max = 480)
        Field("Seats", seats, { v -> seats = v.filter { it.isDigit() } }, keyboardType = KeyboardType.Number, maxLength = 5)
        Muted("Times on this device's clock.", size = 14)
        KitButton("Add ${u.session.noun}", { add() }, busy = busy)
    }
}
