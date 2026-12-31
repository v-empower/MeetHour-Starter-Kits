// Settings: the kit server's address (the kit's web app, which serves the kit API). The default comes from
// mobile/kit.config.json (apiUrl, else the emulator's / simulator's host on apiPort); on a phone, enter your computer's
// address and the web app's port. The choice is kept on the device.
package io.meethour.starterkit.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import io.meethour.starterkit.api.normaliseBase
import io.meethour.starterkit.ui.ButtonVariant
import io.meethour.starterkit.ui.Field
import io.meethour.starterkit.ui.H2
import io.meethour.starterkit.ui.KeyValue
import io.meethour.starterkit.ui.KitAlert
import io.meethour.starterkit.ui.KitButton
import io.meethour.starterkit.ui.KitCard
import io.meethour.starterkit.ui.KitFrame
import io.meethour.starterkit.ui.KitScreen
import io.meethour.starterkit.ui.LocalKit
import io.meethour.starterkit.ui.Muted
import io.meethour.starterkit.ui.ServerState

@Composable
fun SettingsScreen() {
    val kit = LocalKit.current
    val model = kit.model
    var address by remember { mutableStateOf(model.apiBase) }
    var result by remember { mutableStateOf<String?>(null) }
    var checking by remember { mutableStateOf(false) }

    // The answer of the server just chosen.
    LaunchedEffect(kit.state.server, checking) {
        if (!checking) return@LaunchedEffect
        when (kit.state.server) {
            ServerState.Ok -> { result = "Connected to ${model.apiBase}."; checking = false }
            ServerState.Unreachable, ServerState.Error -> { result = kit.state.serverError?.message ?: "No answer."; checking = false }
            ServerState.Loading -> Unit
        }
    }

    fun save(url: String?) {
        val clean = url?.let { normaliseBase(it) }
        if (url != null && clean.isNullOrEmpty()) {
            result = "Enter an address, for example http://${model.platform.localHost}:3000."
            return
        }
        model.useServer(clean)
        address = model.apiBase
        result = null
        checking = true
    }

    KitFrame(title = "Settings") {
        KitScreen {
            KitCard {
                H2("Kit server")
                Muted(
                    "The address of the kit's web app (it serves the kit API the app uses). From mobile/kit.config.json: " +
                        "${model.defaultApiBase}. On a phone, use your computer's address and the web app's port, for example http://192.168.1.20:3000.",
                )
                Field("Address", address, { address = it }, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done, onSubmit = { save(address) })
                KitButton("Save and connect", { save(address) }, busy = checking)
                if (model.apiBase != model.defaultApiBase) {
                    KitButton("Use the address from kit.config.json", { save(null) }, variant = ButtonVariant.Ghost)
                }
                result?.let { KitAlert(it, error = kit.state.server != ServerState.Ok) }
            }
            KitCard {
                H2("This app")
                KeyValue(
                    listOf(
                        "Server" to model.apiBase,
                        "Mode" to (kit.state.mode ?: "unknown"),
                        "Theme" to kit.theme.name.ifEmpty { kit.theme.key },
                        "Use case" to kit.useCase.name.ifEmpty { kit.useCase.key },
                        "Device" to if (model.platform.os == "ios") "iOS" else "Android",
                    ),
                )
                Muted(
                    if (kit.state.fromServer) "The theme, use case and texts come from the kit server (its .env)."
                    else "The theme and texts packaged in the app are shown until the kit server answers.",
                    size = 14,
                )
            }
        }
    }
}
