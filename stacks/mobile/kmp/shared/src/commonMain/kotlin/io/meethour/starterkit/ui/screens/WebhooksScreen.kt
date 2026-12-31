// Host dashboard › Webhooks: the latest events Meet Hour sent to the kit server (signature-checked there), and a button
// that sends a signed test event through the same path.
package io.meethour.starterkit.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.kit.WebhookEvent
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.ui.Badge
import io.meethour.starterkit.ui.BadgeTone
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.ListRow
import io.meethour.starterkit.ui.LoadProblem
import io.meethour.starterkit.ui.Loading
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Mono
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Polling
import io.meethour.starterkit.ui.Screen
import kotlinx.coroutines.launch

@Composable
fun WebhooksScreen() {
    val kit = LocalKit.current
    val router = LocalRouter.current
    val scope = rememberCoroutineScope()
    val code = kit.state.hostCode
    var events by remember { mutableStateOf<List<WebhookEvent>?>(null) }
    var loadError by remember { mutableStateOf<Throwable?>(null) }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    suspend fun auth(e: KitApiError): Boolean {
        if (!e.isHostAuth) return false
        kit.model.signOut()
        router.dismissTo(Screen.Host)
        return true
    }

    suspend fun load() {
        if (code == null) return
        try {
            events = kit.api.host.overview(code).events
            loadError = null
        } catch (e: KitApiError) {
            if (!auth(e)) loadError = e
        }
    }

    Polling(5000, enabled = code != null) { load() }
    LaunchedEffect(code, kit.state.hostCodeLoaded) { if (kit.state.hostCodeLoaded && code == null) router.dismissTo(Screen.Host) }

    fun test() {
        if (code == null) return
        note = ""; error = ""; busy = true
        scope.launch {
            try {
                kit.api.host.webhookTest(code)
                note = "Test webhook received and its signature checked."
                load()
            } catch (e: KitApiError) {
                if (!auth(e)) error = e.message ?: ""
            } finally {
                busy = false
            }
        }
    }

    KitFrame(title = "Webhooks") {
        KitScreen {
            val le = loadError
            if (le != null && events == null) {
                LoadProblem(le) { scope.launch { load() } }
                return@KitScreen
            }
            KitCard {
                H2("Webhook events")
                Muted("Point Meet Hour (Developers › Webhooks) at this address on your public URL. Each event's signature is checked with MEETHOUR_WEBHOOK_SECRET.")
                Mono("/api/webhooks/meethour")
                KitButton("Send a test webhook", { test() }, icon = "send", busy = busy)
                if (note.isNotEmpty()) KitAlert(note)
                if (error.isNotEmpty()) KitAlert(error, error = true)
            }
            val list = events
            when {
                list == null -> Loading("Loading…")
                list.isEmpty() -> Muted("No events yet.")
                else -> for (ev in list) {
                    ListRow(title = ev.type, subtitle = "${ev.meetingId.ifEmpty { "—" }} · ${formatTime(ev.receivedAt)}", mono = true) {
                        if (ev.verified == false) Badge("Not verified", BadgeTone.Wait) else Badge("Verified", BadgeTone.Live)
                    }
                }
            }
        }
    }
}
