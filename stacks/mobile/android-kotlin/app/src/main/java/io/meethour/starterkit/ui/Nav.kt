// Navigation (Navigation Compose): the screens under web-like routes ("home", "book", "waiting/<id>", "host/settings"
// ...), the same pages as the web kit, plus a small router (push / replace / dismissTo / back) like the React Native
// kit's. Deep links: meethourkit://waiting/<id>?t=<token>, meethourkit://host ...
package io.meethour.starterkit.ui

import android.app.Activity
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.DisposableEffect
import androidx.core.util.Consumer
import android.net.Uri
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
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.navigation.navDeepLink
import io.meethour.starterkit.kit.Scheme
import io.meethour.starterkit.ui.screens.BookScreen
import io.meethour.starterkit.ui.screens.EndedScreen
import io.meethour.starterkit.ui.screens.HomeScreen
import io.meethour.starterkit.ui.screens.HostDashboardScreen
import io.meethour.starterkit.ui.screens.HostListScreen
import io.meethour.starterkit.ui.screens.HostSessionScreen
import io.meethour.starterkit.ui.screens.MeetingSettingsScreen
import io.meethour.starterkit.ui.screens.OrdersScreen
import io.meethour.starterkit.ui.screens.ShopScreen
import io.meethour.starterkit.ui.screens.VisitScreen
import io.meethour.starterkit.ui.screens.WaitingScreen
import io.meethour.starterkit.ui.screens.WebhooksScreen

object Routes {
    const val HOME = "home"
    const val BOOK = "book"
    const val SHOP = "shop"
    const val WAITING = "waiting/{id}?t={t}"
    const val VISIT = "visit/{id}?t={t}"
    const val ENDED = "ended?who={who}&id={id}&t={t}"
    const val HOST = "host"
    const val HOST_SETTINGS = "host/settings"
    const val HOST_WEBHOOKS = "host/webhooks"
    const val HOST_CONTACTS = "host/contacts"
    const val HOST_RECORDINGS = "host/recordings"
    const val HOST_ORDERS = "host/orders"
    const val HOST_SESSION = "host/session/{id}?observe={observe}"

    private fun enc(v: String) = Uri.encode(v)
    private fun query(vararg pairs: Pair<String, String?>) =
        pairs.filter { !it.second.isNullOrEmpty() }.joinToString("&") { "${it.first}=${enc(it.second!!)}" }.let { if (it.isEmpty()) "" else "?$it" }

    fun waiting(id: String, token: String? = null) = "waiting/${enc(id)}" + query("t" to token)
    fun visit(id: String, token: String? = null) = "visit/${enc(id)}" + query("t" to token)
    fun ended(who: String, id: String? = null, token: String? = null) = "ended" + query("who" to who, "id" to id, "t" to token)
    fun hostSession(id: String, observe: Boolean = false) = "host/session/${enc(id)}" + (if (observe) "?observe=true" else "")
}

class Router(private val nav: NavHostController) {
    fun push(route: String) = nav.navigate(route) { launchSingleTop = true }

    /** Opens [route] in place of the current screen. */
    fun replace(route: String) {
        val current = nav.currentBackStackEntry?.destination?.id
        nav.navigate(route) {
            if (current != null) popUpTo(current) { inclusive = true }
            launchSingleTop = true
        }
    }

    /** Back to a screen already in the stack (dropping the ones above it), or to it as a new screen. */
    fun dismissTo(route: String) {
        if (!nav.popBackStack(route, inclusive = false)) replace(route)
    }

    fun back() {
        if (nav.previousBackStackEntry != null) nav.popBackStack()
    }

    val canGoBack: Boolean get() = nav.previousBackStackEntry != null
}

val LocalRouter = staticCompositionLocalOf<Router> { error("LocalRouter needs KitApp") }

/** Dark or light status bar icons for the screen in front. */
@Composable
fun StatusBarIcons(darkBackground: Boolean) {
    val view = LocalView.current
    if (view.isInEditMode) return
    SideEffect {
        val window = (view.context as? Activity)?.window ?: return@SideEffect
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = !darkBackground
            isAppearanceLightNavigationBars = !darkBackground
        }
    }
}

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
    StatusBarIcons(darkBackground = kit.scheme == Scheme.Dark)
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

@Composable
fun KitApp(model: KitModel) {
    KitTheme(model) {
        val kit = LocalKit.current
        val nav = rememberNavController()
        val router = remember(nav) { Router(nav) }
        // Back in the app: ask the kit server again (it may have started, or its .env theme may have changed).
        LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { model.refreshServer() }
        // meethourkit:// links while the app is open.
        val activity = LocalActivity.current as? ComponentActivity
        DisposableEffect(activity, nav) {
            val listener = Consumer<Intent> { nav.handleDeepLink(it) }
            activity?.addOnNewIntentListener(listener)
            onDispose { activity?.removeOnNewIntentListener(listener) }
        }
        CompositionLocalProvider(LocalRouter provides router) {
            Box(Modifier.fillMaxSize().background(kit.t.bg)) {
                NavHost(navController = nav, startDestination = Routes.HOME) {
                    composable(Routes.HOME, deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://home" })) { HomeScreen() }
                    composable(Routes.BOOK, deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://book" })) { BookScreen() }
                    composable(Routes.SHOP, deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://shop" })) { ShopScreen() }
                    composable(
                        Routes.WAITING,
                        arguments = listOf(navArgument("id") { type = NavType.StringType }, navArgument("t") { type = NavType.StringType; nullable = true; defaultValue = null }),
                        deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://waiting/{id}?t={t}" }),
                    ) { entry -> WaitingScreen(entry.arguments?.getString("id").orEmpty(), entry.arguments?.getString("t")) }
                    composable(
                        Routes.VISIT,
                        arguments = listOf(navArgument("id") { type = NavType.StringType }, navArgument("t") { type = NavType.StringType; nullable = true; defaultValue = null }),
                        deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://visit/{id}?t={t}" }),
                    ) { entry -> VisitScreen(entry.arguments?.getString("id").orEmpty(), entry.arguments?.getString("t")) }
                    composable(
                        Routes.ENDED,
                        arguments = listOf(
                            navArgument("who") { type = NavType.StringType; nullable = true; defaultValue = null },
                            navArgument("id") { type = NavType.StringType; nullable = true; defaultValue = null },
                            navArgument("t") { type = NavType.StringType; nullable = true; defaultValue = null },
                        ),
                    ) { entry -> EndedScreen(entry.arguments?.getString("who"), entry.arguments?.getString("id"), entry.arguments?.getString("t")) }
                    composable(Routes.HOST, deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://host" })) { HostDashboardScreen() }
                    composable(Routes.HOST_SETTINGS, deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://host/settings" })) { MeetingSettingsScreen() }
                    composable(Routes.HOST_WEBHOOKS, deepLinks = listOf(navDeepLink { uriPattern = "meethourkit://host/webhooks" })) { WebhooksScreen() }
                    composable(Routes.HOST_CONTACTS) { HostListScreen(contacts = true) }
                    composable(Routes.HOST_RECORDINGS) { HostListScreen(contacts = false) }
                    composable(Routes.HOST_ORDERS) { OrdersScreen() }
                    composable(
                        Routes.HOST_SESSION,
                        arguments = listOf(navArgument("id") { type = NavType.StringType }, navArgument("observe") { type = NavType.BoolType; defaultValue = false }),
                    ) { entry -> HostSessionScreen(entry.arguments?.getString("id").orEmpty(), entry.arguments?.getBoolean("observe") == true) }
                }
                if (!kit.state.booted) {
                    // A plain cover for the moment it takes the kit server to say which theme this kit has (no flash of
                    // the bundled theme when the server's .env picks another one).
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
