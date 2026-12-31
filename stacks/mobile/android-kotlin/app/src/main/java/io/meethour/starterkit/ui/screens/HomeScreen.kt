// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
// theme's two feature sections and "How it works" (the web kit's home page).
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import io.meethour.starterkit.kit.formatTime
import io.meethour.starterkit.kit.hasBooking
import io.meethour.starterkit.kit.parseInstant
import io.meethour.starterkit.storage.SavedBooking
import io.meethour.starterkit.ui.Brand
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.H3
import io.meethour.starterkit.ui.Hero
import io.meethour.starterkit.ui.HostButton
import io.meethour.starterkit.ui.IconTile
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitIcon
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.KitText
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Routes
import io.meethour.starterkit.ui.ServerState
import io.meethour.starterkit.ui.ServerUnreachable
import kotlinx.coroutines.launch
import java.time.Year

@Composable
fun HomeScreen() {
    val kit = LocalKit.current
    val t = kit.t
    val u = kit.useCase
    val theme = kit.theme
    val router = LocalRouter.current
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    var howY by remember { mutableIntStateOf(0) }
    var saved by remember { mutableStateOf<List<SavedBooking>>(emptyList()) }
    val cta = if (hasBooking(u)) Routes.BOOK else Routes.HOST
    val sells = (kit.state.payments?.mode ?: u.payment?.mode) == "products"

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { saved = kit.model.store.listBookings() }

    val now = System.currentTimeMillis()
    val recent = saved.filter { b -> (parseInstant(b.startsAt)?.toEpochMilli() ?: 0L) + b.durationMin * 60_000L > now - 60 * 60_000L }

    KitFrame(title = "Home", back = false, titleContent = { Brand() }, actions = { HostButton() }) {
        KitScreen(padded = false, scroll = scroll) {
            Hero {
                if (kit.state.mode == "demo") {
                    Row(
                        Modifier
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.14f))
                            .border(1.dp, Color.White.copy(alpha = 0.3f), CircleShape)
                            .padding(horizontal = 12.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(Modifier.size(8.dp).background(t.kicker, CircleShape))
                        Text("Demo mode: sample data and a 10-minute test meeting", color = Color.White, style = TextStyle(fontSize = 13.sp))
                    }
                }
                Text(theme.texts.title.uppercase(), color = t.kicker, style = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.6.sp))
                Text(
                    theme.texts.text1, color = Color.White, modifier = Modifier.semantics { heading() },
                    style = TextStyle(fontSize = 34.sp, lineHeight = 40.sp, fontWeight = FontWeight.ExtraBold),
                )
                Text(theme.texts.text2, color = Color(0xFFF1F5F9), style = TextStyle(fontSize = 17.sp, lineHeight = 25.sp))
                Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    KitButton(kit.f(u.copy.cta), { router.push(cta) }, iconRight = "arrow-right")
                    KitButton("How it works", { scope.launch { scroll.animateScrollTo(howY) } }, variant = ButtonVariant.OnDark)
                }
            }

            val unreachable = kit.state.server == ServerState.Unreachable
            val serverError = kit.state.serverError
            if (unreachable || (kit.state.server == ServerState.Error && serverError != null) || recent.isNotEmpty()) {
                Section {
                    if (unreachable) ServerUnreachable(serverError) { kit.model.refreshServer() }
                    if (kit.state.server == ServerState.Error && serverError != null) KitAlert(serverError.message ?: "", error = true)
                    if (recent.isNotEmpty()) {
                        KitCard {
                            H2("Your ${u.session.nounPlural}")
                            for (b in recent) {
                                val shape = RoundedCornerShape(12.dp)
                                Row(
                                    Modifier
                                        .fillMaxWidth()
                                        .clip(shape)
                                        .background(t.card)
                                        .border(1.dp, t.border, shape)
                                        .clickable(role = Role.Button) { router.push(Routes.waiting(b.id)) }
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Column(Modifier.weight(1f)) {
                                        H3(b.title)
                                        Muted(formatTime(b.startsAt))
                                    }
                                    KitIcon("chevron-right", color = t.muted)
                                }
                            }
                        }
                    }
                }
            }

            // Live shopping, fundraising: the products (or gifts) right on the home screen (contract 1.1).
            if (sells) Section { ShopPanel() }

            Section(background = t.surface) {
                H2(theme.texts.featuresTitle)
                Muted(theme.texts.featuresText)
                theme.texts.features.forEachIndexed { i, pair ->
                    KitCard {
                        IconTile(theme.featureIcons.getOrNull(i) ?: "check")
                        H3(pair.getOrElse(0) { "" })
                        Muted(pair.getOrElse(1) { "" })
                    }
                }
            }

            Section(modifier = Modifier.onGloballyPositioned { howY = it.positionInParent().y.toInt() }) {
                H2("How it works")
                Muted(u.summary)
                u.copy.steps.forEachIndexed { i, pair ->
                    KitCard {
                        Box(Modifier.size(34.dp).background(t.primary, CircleShape), contentAlignment = Alignment.Center) {
                            Text("${i + 1}", color = t.onPrimary, style = TextStyle(fontWeight = FontWeight.Bold))
                        }
                        H3(kit.f(pair.getOrElse(0) { "" }))
                        Muted(kit.f(pair.getOrElse(1) { "" }))
                    }
                }
            }

            Section(background = t.bandBg) {
                H2(theme.texts.videoTitle, color = t.bandText)
                Text(theme.texts.videoText, color = t.bandMuted, style = KitText.body)
                theme.texts.videofeatures.forEachIndexed { i, pair ->
                    val shape = RoundedCornerShape(16.dp)
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .background(Color.White.copy(alpha = 0.06f), shape)
                            .border(1.dp, Color.White.copy(alpha = 0.14f), shape)
                            .padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        IconTile(theme.videoFeatureIcons.getOrNull(i) ?: "video", background = Color.White.copy(alpha = 0.12f), color = Color.White)
                        H3(pair.getOrElse(0) { "" }, color = t.bandText)
                        Text(pair.getOrElse(1) { "" }, color = t.bandMuted, style = KitText.body)
                    }
                }
                Text(theme.summary, color = t.bandText, style = KitText.body, modifier = Modifier.padding(top = 12.dp))
                KitButton(kit.f(u.copy.cta), { router.push(cta) })
            }

            Column(Modifier.fillMaxWidth()) {
                Box(Modifier.fillMaxWidth().height(0.5.dp).background(t.border))
                Column(Modifier.padding(horizontal = 20.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        "© ${Year.now().value} ${kit.appName}${if (kit.state.mode == "demo") " · Demo mode" else ""}",
                        color = t.text, style = KitText.hint,
                    )
                    // White-label kits carry no Meet Hour branding (contract 1.1).
                    Muted(if (u.whiteLabel) "Photo: Unsplash" else "Video meetings by Meet Hour · Photo: Unsplash", size = 14)
                    Text(
                        "${u.hostLabel}? Open the ${u.hostLabel.lowercase()} dashboard",
                        color = t.link,
                        style = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
                        modifier = Modifier.clickable(role = Role.Button) { router.push(Routes.HOST) }.padding(vertical = 4.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun Section(modifier: Modifier = Modifier, background: Color = Color.Transparent, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().background(background).padding(horizontal = 20.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        content = content,
    )
}
