// Host dashboard › Contacts / Recordings: a list from the kit server (your Meet Hour account in live mode; demo: sample
// contacts, no recordings).
package io.meethour.starterkit.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.ListRow
import io.meethour.starterkit.ui.LoadProblem
import io.meethour.starterkit.ui.Loading
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Screen

private data class Item(val key: String, val title: String, val subtitle: String)

@Composable
fun HostListScreen(contacts: Boolean) {
    val kit = LocalKit.current
    val router = LocalRouter.current
    val code = kit.state.hostCode
    var items by remember { mutableStateOf<List<Item>?>(null) }
    var error by remember { mutableStateOf<Throwable?>(null) }
    var reload by remember { mutableIntStateOf(0) }

    LaunchedEffect(code, reload, kit.state.hostCodeLoaded) {
        if (!kit.state.hostCodeLoaded) return@LaunchedEffect
        if (code == null) { router.dismissTo(Screen.Host); return@LaunchedEffect }
        error = null
        try {
            items = if (contacts) {
                kit.api.host.contacts(code).mapIndexed { i, c -> Item(c.id.ifEmpty { "$i" }, c.name, c.email) }
            } else {
                kit.api.host.recordings(code).mapIndexed { i, r -> Item("${r.meetingId}-$i", r.name, listOf(r.date, r.duration).filter { it.isNotEmpty() }.joinToString(" · ")) }
            }
        } catch (e: KitApiError) {
            if (e.isHostAuth) {
                kit.model.signOut()
                router.dismissTo(Screen.Host)
            } else {
                error = e
            }
        }
    }

    KitFrame(title = if (contacts) "Contacts" else "Recordings") {
        KitScreen {
            val err = error
            val list = items
            when {
                err != null -> LoadProblem(err) { reload++ }
                list == null -> Loading("Loading…")
                list.isEmpty() -> Muted(
                    if (!contacts) {
                        if (kit.state.mode == "live") "No recordings yet."
                        else "Recordings of your meetings show here when you use your own account (recording is on Pro plans and up)."
                    } else "No contacts yet.",
                )
                else -> for (item in list) ListRow(title = item.title, subtitle = item.subtitle.ifEmpty { null })
            }
        }
    }
}
