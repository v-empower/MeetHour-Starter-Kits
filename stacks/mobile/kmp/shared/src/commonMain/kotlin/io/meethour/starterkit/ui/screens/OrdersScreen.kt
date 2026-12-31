// Host dashboard › Orders (live shopping, fundraising): the latest purchases, paid or not (contract 1.1).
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
import io.meethour.starterkit.kit.Order
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.kit.payCopy
import io.meethour.starterkit.kit.shopCopy
import io.meethour.starterkit.ui.Badge
import io.meethour.starterkit.ui.BadgeTone
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.ListRow
import io.meethour.starterkit.ui.LoadProblem
import io.meethour.starterkit.ui.Loading
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Polling
import io.meethour.starterkit.ui.Screen
import kotlinx.coroutines.launch

@Composable
fun OrdersScreen() {
    val kit = LocalKit.current
    val shop = shopCopy(kit.useCase)
    val pay = payCopy(kit.useCase)
    val router = LocalRouter.current
    val scope = rememberCoroutineScope()
    val code = kit.state.hostCode
    var orders by remember { mutableStateOf<List<Order>?>(null) }
    var error by remember { mutableStateOf<Throwable?>(null) }

    suspend fun load() {
        if (code == null) return
        try {
            orders = kit.api.host.overview(code).orders
            error = null
        } catch (e: KitApiError) {
            if (e.isHostAuth) {
                kit.model.signOut()
                router.dismissTo(Screen.Host)
            } else {
                error = e
            }
        }
    }

    Polling(5000, enabled = code != null) { load() }
    LaunchedEffect(code, kit.state.hostCodeLoaded) { if (kit.state.hostCodeLoaded && code == null) router.dismissTo(Screen.Host) }

    KitFrame(title = shop.orders) {
        KitScreen {
            val err = error
            val list = orders
            when {
                err != null && list == null -> LoadProblem(err) { scope.launch { load() } }
                list == null -> Loading("Loading…")
                list.isEmpty() -> Muted(shop.empty)
                else -> for (o in list) {
                    ListRow(
                        title = "${o.productName}${if (o.quantity > 1) " × ${o.quantity}" else ""} · ${formatMoney(o.amount, o.currency)}",
                        subtitle = listOf(o.buyerName, o.buyerEmail, formatTime(o.createdAt)).filter { it.isNotEmpty() }.joinToString(" · "),
                    ) {
                        if (o.status == "paid") Badge(pay.paid, BadgeTone.Live) else Badge(pay.unpaid, BadgeTone.Wait)
                    }
                }
            }
        }
    }
}
