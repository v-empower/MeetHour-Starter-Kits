// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms (the same as the
// web dashboard's tab). Saved on the kit server (GET / POST /api/kit/host/conference) and used from the next join on,
// on the web and in this app.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, on top of the account's saved settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on).
package io.meethour.starterkit.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.isHostAuth
import io.meethour.starterkit.kit.ConferenceAnswer
import io.meethour.starterkit.kit.ConferenceSettings
import io.meethour.starterkit.kit.groupToolbar
import io.meethour.starterkit.kit.resolutionLabel
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.Chip
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.H3
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitIcon
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.KitText
import io.meethour.starterkit.ui.LoadProblem
import io.meethour.starterkit.ui.Loading
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.LocalRouter
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.Routes
import io.meethour.starterkit.ui.Stepper
import io.meethour.starterkit.ui.SwitchRow
import io.meethour.starterkit.ui.hex
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MeetingSettingsScreen() {
    val kit = LocalKit.current
    val t = kit.t
    val theme = kit.theme
    val router = LocalRouter.current
    val scope = rememberCoroutineScope()
    val code = kit.state.hostCode
    var data by remember { mutableStateOf<ConferenceAnswer?>(null) }
    var draft by remember { mutableStateOf<ConferenceSettings?>(null) }
    var loadError by remember { mutableStateOf<Throwable?>(null) }
    var error by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }

    suspend fun handleAuth(e: KitApiError): Boolean {
        if (!e.isHostAuth) return false
        kit.model.signOut()
        router.dismissTo(Routes.HOST)
        return true
    }

    LaunchedEffect(code, reload, kit.state.hostCodeLoaded) {
        if (!kit.state.hostCodeLoaded) return@LaunchedEffect
        if (code == null) { router.dismissTo(Routes.HOST); return@LaunchedEffect }
        loadError = null
        try {
            val d = kit.api.host.conference(code)
            data = d
            draft = d.settings
        } catch (e: KitApiError) {
            if (!handleAuth(e)) loadError = e
        }
    }

    KitFrame(title = "Meeting settings") {
        val d = data
        val dr = draft
        val le = loadError
        KitScreen {
            when {
                le != null -> LoadProblem(le) { reload++ }
                d == null || dr == null || code == null -> Loading("Loading…")
                else -> {
                    val live = d.mode == "live"
                    val labels = d.toolbar.associate { it.value to it.label }
                    val grouped = groupToolbar(d.toolbar.map { it.value })
                    val kitConfigOn = dr.configSource == "kit"
                    fun toggle(v: String) {
                        draft = dr.copy(toolbar = if (v in dr.toolbar) dr.toolbar - v else dr.toolbar + v)
                    }
                    fun setConfig(k: String, v: JsonPrimitive) {
                        draft = dr.copy(config = JsonObject(dr.config + (k to v)))
                    }
                    fun save() {
                        error = ""; status = ""; busy = "save"
                        scope.launch {
                            try {
                                val body = buildJsonObject {
                                    put("toolbar", JsonArray(dr.toolbar.map { JsonPrimitive(it) }))
                                    put("config", dr.config)
                                    put("themeColors", dr.themeColors)
                                    put("configSource", dr.configSource)
                                }
                                draft = kit.api.host.saveConference(code, body)
                                status = "Saved. Meetings joined from now on use these settings."
                            } catch (e: KitApiError) {
                                if (!handleAuth(e)) error = e.message ?: ""
                            } finally {
                                busy = null
                            }
                        }
                    }
                    fun reset() {
                        error = ""; status = ""; busy = "reset"
                        scope.launch {
                            try {
                                draft = kit.api.host.resetConference(code)
                                status = "Back to the use case's settings."
                            } catch (e: KitApiError) {
                                if (!handleAuth(e)) error = e.message ?: ""
                            } finally {
                                busy = null
                            }
                        }
                    }

                    KitCard {
                        H2("Toolbar buttons")
                        Muted("The same buttons as Dashboard › Conference UI Settings. Sent with every join, on top of your account's saved settings.")
                        for ((name, values) in grouped) {
                            Column(Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                H3(name)
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    for (v in values) {
                                        val on = v in dr.toolbar
                                        val label = labels[v] ?: v
                                        Chip(label, { toggle(v) }, icon = if (on) "check" else "plus", selected = on, pill = true, description = "$label, ${if (on) "on" else "off"}")
                                    }
                                }
                            }
                        }
                    }

                    KitCard {
                        H2("Joining and video")
                        Muted("Dashboard › Config Settings.")
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Choice("This kit's settings (below)", kitConfigOn) { draft = dr.copy(configSource = "kit") }
                            Choice("My account's Config Settings${if (live) "" else " (with your own keys)"}", !kitConfigOn, disabled = !live) {
                                draft = dr.copy(configSource = "account")
                            }
                        }
                        for (o in d.configOptions) {
                            val current = dr.config[o.key] as? JsonPrimitive
                            when (o.kind) {
                                "bool" -> SwitchRow(o.label, current?.booleanOrNull == true, { setConfig(o.key, JsonPrimitive(it)) }, disabled = !kitConfigOn)
                                "int" -> Column(Modifier.padding(vertical = 8.dp)) {
                                    Stepper(
                                        o.label, current?.doubleOrNull?.toInt() ?: 0, { setConfig(o.key, JsonPrimitive(it)) },
                                        min = o.min ?: 0, max = o.max ?: 100, disabled = !kitConfigOn,
                                    )
                                }
                                else -> {
                                    val value = current?.content ?: ""
                                    Column(Modifier.padding(vertical = 8.dp).alpha(if (kitConfigOn) 1f else 0.55f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(o.label, color = t.text, style = KitText.body)
                                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Chip("Not set", { setConfig(o.key, JsonPrimitive("")) }, selected = value.isEmpty(), disabled = !kitConfigOn)
                                            for (v in o.values) Chip(resolutionLabel(v), { setConfig(o.key, JsonPrimitive(v)) }, selected = value == v, disabled = !kitConfigOn)
                                        }
                                    }
                                }
                            }
                        }
                        val resolution = (dr.config["customResolution"] as? JsonPrimitive)?.content
                        if (resolution == "1080" || resolution == "2160") Muted("Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.", size = 14)
                    }

                    KitCard {
                        H2("Colours")
                        SwitchRow("Use this kit's theme colours in the meeting", dr.themeColors, { draft = dr.copy(themeColors = it) })
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (c in listOf(theme.colors.primary, theme.colors.dark, theme.colors.accent)) {
                                Box(Modifier.size(width = 44.dp, height = 28.dp).clip(RoundedCornerShape(8.dp)).background(hex(c)).border(1.dp, t.border, RoundedCornerShape(8.dp)))
                            }
                        }
                        Muted("Sets ACCENT1_COLOR, SECONDARY_COLOR, ACCENT2_COLOR and BRAND_WATERMARK_BACKGROUND. Off: your account's Conference UI colours.", size = 14)
                    }

                    KitCard {
                        H2("Preview")
                        val stage = if (dr.themeColors) hex(theme.colors.dark) else Color(0xFF111827)
                        val accent = if (dr.themeColors) hex(theme.colors.primary) else Color(0xFF4B6790)
                        val shape = RoundedCornerShape(12.dp)
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .clip(shape)
                                .background(stage)
                                .border(1.dp, t.border, shape)
                                .semantics(mergeDescendants = true) { contentDescription = "Meeting preview with ${dr.toolbar.size} toolbar buttons" },
                        ) {
                            Row(Modifier.fillMaxWidth().height(120.dp).padding(10.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                repeat(2) { Box(Modifier.weight(1f).height(100.dp).clip(RoundedCornerShape(8.dp)).background(Color.White.copy(alpha = 0.1f))) }
                            }
                            FlowRow(
                                Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.35f)).padding(8.dp),
                                horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
                                verticalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                dr.toolbar.take(14).forEachIndexed { i, v ->
                                    PreviewKey((labels[v] ?: v).take(1), if (v == "hangup") Color(0xFFDC2626) else if (i == 0) accent else Color.White.copy(alpha = 0.14f))
                                }
                                if (dr.toolbar.size > 14) PreviewKey("+${dr.toolbar.size - 14}", Color.White.copy(alpha = 0.14f))
                            }
                        }
                        Muted("${dr.toolbar.size} buttons · meeting options: ${dr.meetingOptions.joinToString(", ").ifEmpty { "none" }}", size = 14)
                        Muted("In this app the toolbar comes with each join token (Conference UI Settings); recording, tile view, invite and sharing a video also become the Meet Hour SDK's feature flags.", size = 14)
                    }

                    if (error.isNotEmpty()) KitAlert(error, error = true)
                    if (status.isNotEmpty()) KitAlert(status)
                    KitButton("Save meeting settings", { save() }, icon = "save", busy = busy == "save", disabled = busy != null)
                    KitButton("Use the use case's settings", { reset() }, variant = ButtonVariant.Ghost, busy = busy == "reset", disabled = busy != null)
                }
            }
        }
    }
}

@Composable
private fun PreviewKey(text: String, color: Color) {
    Box(
        Modifier.widthIn(min = 26.dp).height(26.dp).clip(RoundedCornerShape(7.dp)).background(color).padding(horizontal = 4.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, color = Color.White, style = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Bold)) }
}

@Composable
private fun Choice(label: String, selected: Boolean, disabled: Boolean = false, onClick: () -> Unit) {
    val t = LocalKit.current.t
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .alpha(if (disabled) 0.5f else 1f)
            .clip(shape)
            .background(if (selected) t.primarySoft else t.card)
            .border(if (selected) 2.dp else 1.dp, if (selected) t.primary else t.border, shape)
            .clickable(enabled = !disabled, role = Role.RadioButton, onClick = onClick)
            .semantics(mergeDescendants = true) { this.selected = selected; contentDescription = label }
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        KitIcon(if (selected) "check-circle" else "circle", size = 20.dp, color = if (selected) t.link else t.muted)
        Text(label, color = t.text, style = KitText.body, modifier = Modifier.weight(1f))
    }
}
