// Navigation: a stack of screens (the same pages as the web kit: home, book, waiting, visit, host ...) with a small router
// like the React Native kit's (push / replace / dismissTo / back), the screen frame with its header, and the app root.
package io.meethour.starterkit.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import io.meethour.starterkit.kit.Scheme
import io.meethour.starterkit.platform.PlatformBackHandler
import io.meethour.starterkit.platform.SystemBarIcons
import io.meethour.starterkit.ui.screens.BookScreen
import io.meethour.starterkit.ui.screens.EndedScreen
import io.meethour.starterkit.ui.screens.HomeScreen
import io.meethour.starterkit.ui.screens.HostDashboardScreen
import io.meethour.starterkit.ui.screens.HostListScreen
import io.meethour.starterkit.ui.screens.HostSessionScreen
import io.meethour.starterkit.ui.screens.OrdersScreen
import io.meethour.starterkit.ui.screens.SettingsScreen
import io.meethour.starterkit.ui.screens.ShopScreen
import io.meethour.starterkit.ui.screens.VisitScreen
import io.meethour.starterkit.ui.screens.WaitingScreen
import io.meethour.starterkit.ui.screens.WebhooksScreen

/** The app's screens. */
sealed interface Screen {
    data object Home : Screen
    data object Book : Screen
    data object Shop : Screen
    data class Waiting(val id: String, val token: String? = null) : Screen
    data class Visit(val id: String, val token: String? = null) : Screen
    data class Ended(val who: String, val id: String? = null, val token: String? = null) : Screen
    data object Host : Screen
    data object HostWebhooks : Screen
    data object HostContacts : Screen
    data object HostRecordings : Screen
    data object HostOrders : Screen
    data class HostSession(val id: String, val observe: Boolean = false) : Screen
    data object Settings : Screen
}

class Router(start: Screen = Screen.Home) {
    private class Entry(val screen: Screen, val key: Int)
    private var next = 0
    private val stack = mutableStateListOf(Entry(start, next++))

    val current: Screen get() = stack.last().screen
    internal val currentKey: Int get() = stack.last().key
    val canGoBack: Boolean get() = stack.size > 1
    val screens: List<Screen> get() = stack.map { it.screen }

    fun push(screen: Screen) {
        if (current != screen) stack.add(Entry(screen, next++))
    }

    /** Opens [screen] in place of the current one. */
    fun replace(screen: Screen) {
        stack[stack.lastIndex] = Entry(screen, next++)
    }

    /** Back to a screen already in the stack (dropping the ones above it), or to it in place of the current one. */
    fun dismissTo(screen: Screen) {
        val i = stack.indexOfLast { it.screen == screen }
        if (i >= 0) {
            while (stack.lastIndex > i) stack.removeAt(stack.lastIndex)
        } else {
            replace(screen)
        }
    }

    fun back() {
        if (canGoBack) stack.removeAt(stack.lastIndex)
    }
}

val LocalRouter = staticCompositionLocalOf<Router> { error("LocalRouter needs KitApp") }

/** A screen with the app's header: back arrow, title (or [titleContent]) and actions on the right. */
@Composable
fun KitFrame(
    title: String,
    back: Boolean = true,
    titleContent: (@Composable () -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable () -> Unit,
) {
    val kit = LocalKit.current
    val t = kit.t
    val router = LocalRouter.current
    SystemBarIcons(darkBackground = kit.scheme == Scheme.Dark)
    Column(Modifier.fillMaxSize().background(t.bg)) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(t.bg)
                .statusBarsPadding()
                .height(56.dp)
                .padding(start = if (back && router.canGoBack) 4.dp else 16.dp, end = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (back && router.canGoBack) {
                Box(
                    Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .clickable(role = Role.Button) { router.back() }
                        .semantics { contentDescription = "Back" },
                    contentAlignment = Alignment.Center,
                ) { KitIcon("arrow-left", size = 24.dp, color = t.text) }
            }
            Box(Modifier.weight(1f)) {
                if (titleContent != null) titleContent()
                else Text(
                    title, color = t.text, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    style = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold), modifier = Modifier.semantics { heading() },
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, content = actions)
        }
        Box(Modifier.weight(1f)) { content() }
    }
}

/** One screen of the stack. */
@Composable
fun ScreenContent(screen: Screen) {
    when (screen) {
        Screen.Home -> HomeScreen()
        Screen.Book -> BookScreen()
        Screen.Shop -> ShopScreen()
        is Screen.Waiting -> WaitingScreen(screen.id, screen.token)
        is Screen.Visit -> VisitScreen(screen.id, screen.token)
        is Screen.Ended -> EndedScreen(screen.who, screen.id, screen.token)
        Screen.Host -> HostDashboardScreen()
        Screen.HostWebhooks -> WebhooksScreen()
        Screen.HostContacts -> HostListScreen(contacts = true)
        Screen.HostRecordings -> HostListScreen(contacts = false)
        Screen.HostOrders -> OrdersScreen()
        is Screen.HostSession -> HostSessionScreen(screen.id, screen.observe)
        Screen.Settings -> SettingsScreen()
    }
}

/** The app: the kit's theme, the screen stack, the loading cover until the kit server says which kit this is. */
@Composable
fun KitApp(model: KitModel, router: Router = remember { Router() }) {
    KitTheme(model) {
        val kit = LocalKit.current
        // Back in the app: ask the kit server again (it may have started, or its .env theme may have changed).
        LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { model.refreshServer() }
        PlatformBackHandler(enabled = router.canGoBack) { router.back() }
        CompositionLocalProvider(LocalRouter provides router) {
            val holder = rememberSaveableStateHolder()
            Box(Modifier.fillMaxSize().background(kit.t.bg)) {
                val key = router.currentKey
                holder.SaveableStateProvider(key) { ScreenContent(router.current) }
                if (!kit.state.booted) {
                    // A plain cover for the moment it takes the kit server to say which theme this kit has (no flash of
                    // the packed theme when the server's .env picks another one).
                    val dark = kit.scheme == Scheme.Dark
                    Box(
                        Modifier.fillMaxSize().background(if (dark) Color(0xFF0B0F14) else Color.White).semantics { contentDescription = "Loading" },
                        contentAlignment = Alignment.Center,
                    ) { CircularProgressIndicator(color = if (dark) Color(0xFFE5E7EB) else Color(0xFF475569)) }
                }
            }
        }
    }
}
