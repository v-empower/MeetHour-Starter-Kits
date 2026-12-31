// Products a use case sells (live shopping) or gifts (fundraising; contract 1.1): pick one, give a name and e-mail,
// pay (Stripe Checkout in the system browser, or test payments at once). Orders are remembered on this device with
// their private token so their status shows here, and they are checked again when the app comes back from the payment
// page. The same panel as the web kit's components/Shop.tsx: on the home screen, and as its own screen from the meeting.
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.kit.Order
import io.meethour.starterkit.kit.Product
import io.meethour.starterkit.kit.formatMoney
import io.meethour.starterkit.ui.Badge
import io.meethour.starterkit.ui.BadgeTone
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.Field
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.H3
import io.meethour.starterkit.ui.IconTile
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.ListRow
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.remoteImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")

/** Test payments when the kit server has no Stripe key (or has not said yet). */
@Composable
fun testPayments(): Boolean = LocalKit.current.state.payments?.provider != "stripe"

/** "Test payment: no money is taken." with the accent bar of the web kit's .pay-test. */
@Composable
fun PayTestNote(text: String) {
    val t = LocalKit.current.t
    Row(Modifier.padding(top = 4.dp)) {
        Box(Modifier.width(3.dp).height(20.dp).background(t.accent))
        Text(text, color = t.muted, style = TextStyle(fontSize = 14.sp, lineHeight = 20.sp), modifier = Modifier.padding(start = 10.dp))
    }
}

/** The shop as its own screen (from the meeting). */
@Composable
fun ShopScreen() {
    val kit = LocalKit.current
    KitFrame(title = kit.f(kit.useCase.copy.shop.title)) {
        KitScreen { ShopPanel(showTitle = false) }
    }
}

/** The shop: products, the order form for the picked one, and this device's orders. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ColumnScope.ShopPanel(showTitle: Boolean = true, prefillName: String? = null) {
    val kit = LocalKit.current
    val t = kit.t
    val u = kit.useCase
    val shop = u.copy.shop
    val pay = u.copy.pay
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val icon = if (u.key == "fundraising") "heart" else "shopping-bag"
    val test = testPayments()
    var products by remember { mutableStateOf<List<Product>?>(null) }
    var picked by remember { mutableStateOf<Product?>(null) }
    var orders by remember { mutableStateOf<List<Order>>(emptyList()) }
    var name by remember { mutableStateOf(prefillName ?: "") }
    var email by remember { mutableStateOf("") }
    var quantity by remember { mutableStateOf("1") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    suspend fun refreshOrders() {
        val saved = withContext(Dispatchers.IO) { kit.model.store.listOrders() }.takeLast(5)
        orders = saved.mapNotNull { o -> runCatching { kit.api.getOrder(o.id, o.token) }.getOrNull() }.reversed()
    }

    LaunchedEffect(u.key) {
        error = ""
        try {
            products = kit.api.products()
        } catch (e: KitApiError) {
            error = e.message ?: ""
        }
        refreshOrders()
    }
    // Back from the payment page: the orders' status again.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { scope.launch { refreshOrders() } }

    fun buy(p: Product) {
        error = ""
        if (name.isBlank()) { error = "Please enter your name."; return }
        if (!EMAIL.matches(email.trim())) { error = "Please enter a valid e-mail address."; return }
        busy = true
        scope.launch {
            try {
                val r = kit.api.order(p.id, (quantity.toIntOrNull() ?: 1).coerceIn(1, 10), name.trim(), email.trim())
                withContext(Dispatchers.IO) { kit.model.store.saveOrder(r.order.id, r.orderToken) }
                val url = r.checkoutUrl
                if (url != null && r.order.status != "paid") {
                    // Stripe Checkout in the system browser; the orders are checked again when the app comes back.
                    if (!openInBrowser(context, url)) error = "No browser to open the payment page."
                } else {
                    picked = null
                }
                refreshOrders()
            } catch (e: KitApiError) {
                error = e.message ?: ""
            } finally {
                busy = false
            }
        }
    }

    val list = products
    if (list == null) {
        if (error.isNotEmpty()) KitAlert(error, error = true)
        return
    }
    if (showTitle) H2(kit.f(shop.title))
    if (test) PayTestNote(kit.f(pay.test))
    for (p in list) {
        val selected = picked?.id == p.id
        val image = remoteImage(p.imageUrl?.takeIf { it.startsWith("http") })
        val shape = RoundedCornerShape(16.dp)
        Column(
            Modifier
                .fillMaxWidth()
                .background(t.card, shape)
                .border(if (selected) 2.dp else 1.dp, if (selected) t.primary else t.border, shape)
                .padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (image != null) Image(image, null, Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
            else IconTile(icon)
            H3(p.name)
            if (p.description.isNotEmpty()) Muted(p.description)
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(10.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(formatMoney(p.price, p.currency), color = t.text, style = TextStyle(fontSize = 17.sp, fontWeight = FontWeight.Bold))
                KitButton(kit.f(shop.buy), { picked = p; quantity = "1" }, small = true, label = "${kit.f(shop.buy)}: ${p.name}")
            }
        }
    }
    picked?.let { p ->
        KitCard {
            H3("${p.name} · ${formatMoney(p.price, p.currency)}")
            Field("Your name", name, { name = it }, maxLength = 60)
            Field("E-mail", email, { email = it }, keyboardType = KeyboardType.Email)
            Field(kit.f(shop.quantity), quantity, { v -> quantity = v.filter { it.isDigit() } }, keyboardType = KeyboardType.Number, maxLength = 2)
            val total = formatMoney(p.price * ((quantity.toIntOrNull() ?: 1).coerceIn(1, 10)), p.currency)
            KitButton(if (busy && !test) kit.f(pay.redirect) else kit.f(pay.button, mapOf("amount" to total)), { buy(p) }, busy = busy, icon = "credit-card")
            KitButton("Cancel", { picked = null }, variant = ButtonVariant.Ghost)
        }
    }
    if (error.isNotEmpty()) KitAlert(error, error = true)
    if (orders.isNotEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (o in orders) {
                ListRow(title = if (o.quantity > 1) "${o.productName} × ${o.quantity}" else o.productName, subtitle = formatMoney(o.amount, o.currency)) {
                    if (o.status == "paid") Badge(kit.f(pay.paid), BadgeTone.Live) else Badge(kit.f(pay.unpaid), BadgeTone.Wait)
                }
            }
            if (orders.any { it.status == "paid" }) Muted(kit.f(shop.ordered))
            else KitButton("Refresh", { scope.launch { refreshOrders() } }, variant = ButtonVariant.Ghost, icon = "refresh-cw")
        }
    }
}
