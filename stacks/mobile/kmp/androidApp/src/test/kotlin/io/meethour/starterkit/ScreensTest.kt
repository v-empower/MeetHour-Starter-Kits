package io.meethour.starterkit

import android.os.Looper
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.kit.bookModel
import io.meethour.starterkit.kit.demoCopy
import io.meethour.starterkit.kit.hasBooking
import io.meethour.starterkit.kit.homeModel
import io.meethour.starterkit.kit.hostModel
import io.meethour.starterkit.kit.payCopy
import io.meethour.starterkit.kit.shopCopy
import io.meethour.starterkit.ui.KitModel
import io.meethour.starterkit.ui.KitTheme
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Router
import io.meethour.starterkit.ui.Screen
import io.meethour.starterkit.ui.ScreenContent
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Renders the real Compose screens (shared/: ui/screens) on Android (Robolectric), against an in-memory kit server
 * answering like a demo kit: every use case (18) in light and dark (home, booking, waiting room with the payment step,
 * host dashboard, shop, ended), and every theme (22 + My brand) in light and dark (home and host dashboard).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private data class Cell(val theme: String, val useCase: String, val dark: Boolean)

    /** Runs what is queued on the main thread (the kit API answers come back there) until [condition] holds. */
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

    private fun render(cells: List<Cell>, screens: (KitModel) -> List<Screen>, expected: (KitModel, Cell) -> List<String>): Int {
        val server = FakeKitServer(TestKit.catalog)
        val model = KitModel(FakePlatform(), server.engine, bootDelayMs = 0)
        runBlocking { model.signIn("demo") }
        var cell by mutableStateOf<Cell?>(null)
        compose.setContent {
            val current = cell ?: return@setContent
            key(current) {
                KitTheme(model, dark = current.dark) {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        for (screen in screens(model)) {
                            CompositionLocalProvider(LocalRouter provides Router(screen)) {
                                Box(Modifier.fillMaxWidth().height(1800.dp)) { ScreenContent(screen) }
                            }
                        }
                    }
                }
            }
        }
        val failures = mutableListOf<String>()
        var done = 0
        for (c in cells) {
            server.theme = c.theme
            server.useCase = c.useCase
            try {
                runBlocking { model.loadServer() }
                check(model.state.kit.theme.key == c.theme && model.state.kit.useCase.key == c.useCase) { "the kit server's kit was not taken" }
                cell = c
                val want = expected(model, c)
                if (!settle(60_000) { want.all { shows(it) } }) throw AssertionError("not shown: ${want.filterNot { shows(it) }}")
                done++
            } catch (e: Throwable) {
                failures += "${c.theme} × ${c.useCase} ${if (c.dark) "dark" else "light"}: ${e.message?.lineSequence()?.firstOrNull()}"
                if (failures.size >= 5) break
            }
        }
        assertTrue("screens did not render:\n${failures.joinToString("\n")}", failures.isEmpty())
        return done
    }

    @Test
    fun rendersEveryUseCaseLightAndDark() {
        val cells = TestKit.catalog.useCases.keys.flatMap { u -> listOf(Cell("clinic", u, false), Cell("clinic", u, true)) }
        val done = render(
            cells,
            screens = { model ->
                val u = model.state.kit.useCase
                buildList {
                    add(Screen.Home)
                    if (hasBooking(u)) add(Screen.Book)
                    add(Screen.Waiting("b_1", "tok"))
                    add(Screen.Host)
                    if (u.payment?.mode == "products") add(Screen.Shop)
                    add(Screen.Ended("guest", "b_1", "tok"))
                }
            },
            expected = { model, _ ->
                val kit = model.state.kit
                val u = kit.useCase
                val payments = model.state.payments
                val home = homeModel(kit, payments, "demo")
                val host = hostModel(u, payments, "demo")
                buildList {
                    add(home.title); add(home.cta); add(home.featuresTitle); add(home.videoTitle); add(home.credit)
                    if (hasBooking(u)) add(bookModel(u, payments).intro)
                    add(demoCopy(u).booked)
                    add(host.upcomingTitle)
                    host.planBadge?.let { add(it) }
                    host.observeButton?.let { add(it) }
                    host.ordersTitle?.let { add(it) }
                    when {
                        u.payment?.mode == "booking" -> { add(payCopy(u).required); add(payCopy(u).test) }
                        u.admit -> add(makeText(u.copy.waiting.title, u))
                        else -> add(makeText(u.copy.book.done, u))
                    }
                    if (u.payment?.mode == "products") { add(u.products.first().name); add(shopCopy(u).title) }
                    add(makeText(u.copy.visit.ended, u))
                }
            },
        )
        assertEquals(36, done)
    }

    @Test
    fun rendersEveryThemeLightAndDark() {
        val themes = TestKit.catalog.themes.map { it.key } + "my-brand"
        val cells = themes.flatMap { t -> listOf(Cell(t, "telehealth", false), Cell(t, "telehealth", true)) }
        val done = render(
            cells,
            screens = { listOf(Screen.Home, Screen.Host) },
            expected = { model, c ->
                val kit = model.state.kit
                val home = homeModel(kit, model.state.payments, "demo")
                buildList {
                    add(home.kicker); add(home.title); add(home.lead); add(home.featuresTitle); add(home.videoTitle)
                    addAll(home.features.map { it.title })
                    add(hostModel(kit.useCase, null, "demo").upcomingTitle)
                    if (c.theme == "my-brand") add("Acme Care")
                }
            },
        )
        assertEquals(46, done)
    }

    private fun makeText(text: String, u: io.meethour.starterkit.kit.UseCase): String =
        io.meethour.starterkit.kit.makeFill(u)(text, mapOf("time" to "", "title" to "")).substringBefore("  ").take(24)
}
