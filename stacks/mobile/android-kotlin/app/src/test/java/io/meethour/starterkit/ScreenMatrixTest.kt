package io.meethour.starterkit

import android.app.Application
import android.os.Looper
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.dp
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import io.meethour.starterkit.kit.hasBooking
import io.meethour.starterkit.kit.makeFill
import io.meethour.starterkit.ui.KitModel
import io.meethour.starterkit.ui.KitTheme
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Router
import io.meethour.starterkit.ui.screens.BookScreen
import io.meethour.starterkit.ui.screens.EndedScreen
import io.meethour.starterkit.ui.screens.HomeScreen
import io.meethour.starterkit.ui.screens.HostDashboardScreen
import io.meethour.starterkit.ui.screens.HostListScreen
import io.meethour.starterkit.ui.screens.MeetingSettingsScreen
import io.meethour.starterkit.ui.screens.OrdersScreen
import io.meethour.starterkit.ui.screens.ShopScreen
import io.meethour.starterkit.ui.screens.WaitingScreen
import io.meethour.starterkit.ui.screens.WebhooksScreen
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Renders the app's screens for every theme (the 22 dashboard themes and My brand) × every use case (18), against an
 * in-memory kit server answering like a demo kit, and checks each screen shows that theme's and use case's texts:
 * home (with the shop for products use cases), booking, waiting room (with the payment step of paid bookings), ended,
 * host dashboard (observer button, plan badge, orders), meeting settings, webhooks, contacts, recordings, orders, shop.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ScreenMatrixTest {
    @get:Rule
    val compose = createComposeRule()

    private data class Cell(val theme: String, val useCase: String)

    /**
     * Runs what is queued on the main thread (the screens' kit API answers come back there) until [condition] holds.
     * Delayed work (polling every few seconds) does not run: the clock does not move.
     */
    private fun settle(timeoutMs: Long, condition: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            compose.waitForIdle()
            if (condition()) return true
            Thread.sleep(20)
        }
        return condition()
    }

    private fun shows(text: String): Boolean =
        text.isEmpty() || compose.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun rendersEveryScreenForEveryThemeAndUseCase() {
        val catalog = TestKit.catalog
        val server = FakeKitServer(catalog)
        val app = ApplicationProvider.getApplicationContext<Application>()
        // Photos fail at once (nothing listens there): the banner falls back to the theme gradient, as with no server.
        val model = KitModel(app, server, "http://127.0.0.1:9")
        check(settle(30_000) { model.state.hostCodeLoaded }) { "the stored host code was not read" }
        runBlocking { model.signIn("demo") }
        check(model.state.hostCode == "demo") { "host sign-in did not finish" }

        var cell by mutableStateOf<Cell?>(null)
        compose.setContent {
            KitTheme(model) {
                val nav = rememberNavController()
                CompositionLocalProvider(LocalRouter provides remember(nav) { Router(nav) }) {
                    val current = cell ?: return@CompositionLocalProvider
                    key(current) {
                        val u = model.state.kit.useCase
                        val sells = u.payment?.mode == "products"
                        Column(Modifier.verticalScroll(rememberScrollState())) {
                            val screens = buildList<@androidx.compose.runtime.Composable () -> Unit> {
                                add { HomeScreen() }
                                if (hasBooking(u)) add { BookScreen() }
                                add { WaitingScreen("b_1", "tok") }
                                add { EndedScreen("guest", "b_1", "tok") }
                                add { HostDashboardScreen() }
                                add { MeetingSettingsScreen() }
                                add { WebhooksScreen() }
                                add { HostListScreen(contacts = true) }
                                add { HostListScreen(contacts = false) }
                                if (sells) add { OrdersScreen() }
                                if (sells) add { ShopScreen() }
                            }
                            for (screen in screens) Box(Modifier.fillMaxWidth().height(1600.dp)) { screen() }
                        }
                    }
                }
            }
        }

        val themes = catalog.themes.map { it.key } + "my-brand"
        val failures = mutableListOf<String>()
        var cells = 0
        for (themeKey in themes) {
            if (failures.size >= 5) break
            for (u in catalog.useCases.values) {
                server.theme = themeKey
                server.useCase = u.key
                try {
                    runBlocking { model.loadServer() }
                    check(model.state.kit.theme.key == themeKey && model.state.kit.useCase.key == u.key) { "the kit server's theme and use case were not taken" }
                    cell = Cell(themeKey, u.key)
                    val f = makeFill(u)
                    val fill = { s: String? -> f(s, emptyMap()) }
                    val theme = model.state.kit.theme
                    val expected = buildList {
                        add(theme.texts.text1)
                        add(fill(u.copy.cta))
                        add(theme.texts.featuresTitle)
                        add(theme.texts.videoTitle)
                        if (hasBooking(u)) add(fill(u.copy.book.intro))
                        add(fill(u.copy.visit.ended))
                        add(fill(u.copy.demo.booked))
                        add(fill(u.copy.host.title))
                        add(fill(u.copy.host.upcoming))
                        add("Toolbar buttons")
                        add("Webhook events")
                        add("Sam Lee")
                        when {
                            u.payment?.mode == "booking" -> add(fill(u.copy.pay.required))
                            u.admit -> add(fill(u.copy.waiting.title))
                            else -> add(fill(u.copy.book.done))
                        }
                        if (u.observer) add(fill(u.copy.observer.button))
                        if (u.plan == "webinar") add(fill(u.copy.plan["webinar"]))
                        if (u.payment?.mode == "products") {
                            add(u.products.first().name)
                            add("sam@example.com")
                            add(fill(u.copy.pay.test))
                        }
                        if (themeKey == "my-brand") add("Acme Care")
                    }
                    // Generous: a busy machine can take a while to lay out a dozen screens.
                    if (!settle(90_000) { expected.all { shows(it) } }) throw AssertionError("not shown: ${expected.filterNot { shows(it) }}")
                    cells++
                } catch (e: Throwable) {
                    failures += "$themeKey × ${u.key}: ${e.message?.lineSequence()?.firstOrNull()}"
                    // One broken screen breaks it for every theme: stop after a few instead of waiting out each cell.
                    if (failures.size >= 5) break
                }
            }
        }
        assertTrue("screens did not render:\n${failures.joinToString("\n")}", failures.isEmpty())
        assertTrue(cells == 23 * 18)
    }
}
