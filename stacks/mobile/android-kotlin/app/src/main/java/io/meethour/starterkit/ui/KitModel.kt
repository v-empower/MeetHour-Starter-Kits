// App-wide state: the kit (theme, use case, name), the kit API client, what the kit server said about itself
// (/api/kit/config) and the host's sign-in.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// bundled in the app (kit.config.json + kit/catalog.json, packed as assets) is only the fallback while the server
// cannot be reached.
package io.meethour.starterkit.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.meethour.starterkit.api.HttpTransport
import io.meethour.starterkit.api.KitApi
import io.meethour.starterkit.api.UrlConnectionTransport
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.resolveApiBase
import io.meethour.starterkit.kit.Catalog
import io.meethour.starterkit.kit.Kit
import io.meethour.starterkit.kit.KitConfig
import io.meethour.starterkit.kit.Payments
import io.meethour.starterkit.kit.kitFromServer
import io.meethour.starterkit.kit.parseCatalog
import io.meethour.starterkit.kit.parseKitConfig
import io.meethour.starterkit.kit.resolveKit
import io.meethour.starterkit.storage.SecureStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class ServerState { Loading, Ok, Unreachable, Error }

/** What the screens read (LocalKit). */
data class KitState(
    val kit: Kit,
    /** Where the theme and texts come from right now: the kit server, or the copy bundled in the app. */
    val fromServer: Boolean = false,
    /** True once the kit server answered (or did not, within a moment): screens show the server's theme from then on. */
    val booted: Boolean = false,
    /** demo or live, once the kit server said so. */
    val mode: String? = null,
    val hostCodeHint: String? = null,
    /** Payments of this use case (contract 1.1), null when it takes none. */
    val payments: Payments? = null,
    val server: ServerState = ServerState.Loading,
    val serverError: KitApiError? = null,
    /** The signed-in host code; null when signed out. */
    val hostCode: String? = null,
    /** False while the host code is read from the device. */
    val hostCodeLoaded: Boolean = false,
)

class KitModel @JvmOverloads constructor(
    app: Application,
    transport: HttpTransport = UrlConnectionTransport(),
    apiBaseOverride: String? = null,
) : AndroidViewModel(app) {
    val store = SecureStore(app)
    val catalog: Catalog = parseCatalog(app.assets.open("kit/catalog.json").bufferedReader().use { it.readText() })
    val config: KitConfig = parseKitConfig(app.assets.open("kit.config.json").bufferedReader().use { it.readText() })

    /** kit.config.json "apiUrl" (your computer's address for a phone), else the emulator's host on "apiPort". */
    val apiBase: String = apiBaseOverride ?: resolveApiBase(config.apiUrl, config.apiPort)
    val api = KitApi(apiBase, transport)

    var state by mutableStateOf(KitState(kit = resolveKit(catalog, config)))
        private set

    init {
        // Do not keep the first screen waiting for a server that is down: after a moment, show the bundled kit.
        viewModelScope.launch {
            delay(1500)
            state = state.copy(booted = true)
        }
        viewModelScope.launch {
            val code = withContext(Dispatchers.IO) { store.getHostCode() }
            // A sign-in that finished meanwhile wins over what was stored.
            state = state.copy(hostCode = state.hostCode ?: code, hostCodeLoaded = true)
        }
    }

    /** Asks the kit server which kit this is (at start and whenever the app comes back to the front). */
    fun refreshServer() {
        viewModelScope.launch { loadServer() }
    }

    /** GET /api/kit/config: the server's theme, use case, name, mode and payments win over the bundled copy. */
    suspend fun loadServer() {
        state = try {
            val answer = api.config()
            val fromServer = kitFromServer(answer.theme, answer.useCase, answer.appName)
            state.copy(
                kit = fromServer ?: state.kit,
                fromServer = fromServer != null || state.fromServer,
                mode = if (answer.mode == "live") "live" else "demo",
                hostCodeHint = answer.hostCodeHint,
                payments = answer.payments,
                server = ServerState.Ok,
                serverError = null,
                booted = true,
            )
        } catch (e: KitApiError) {
            state.copy(
                server = if (e.code == "network" || e.code == "timeout") ServerState.Unreachable else ServerState.Error,
                serverError = e,
                booted = true,
            )
        }
    }

    /** Checks the code with the kit server (401 host_auth when wrong), then keeps it on the device. */
    suspend fun signIn(code: String) {
        val clean = code.trim()
        api.host.login(clean)
        withContext(Dispatchers.IO) { store.setHostCode(clean) }
        state = state.copy(hostCode = clean, hostCodeLoaded = true)
    }

    fun signOut() {
        store.clearHostCode()
        state = state.copy(hostCode = null)
    }
}
