// App-wide state: the kit (theme, use case, name), the kit API client, what the kit server said about itself
// (/api/kit/config), the host's sign-in and the kit server address.
//
// The kit server is the source of truth for the theme, the use case and the app name: it reads them from its .env
// (KIT_THEME, KIT_USE_CASE, KIT_BRAND_*), which is what the Meet Hour Studio rewrites when it themes a kit. The copy
// packed in the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
package io.meethour.starterkit.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.ktor.client.engine.HttpClientEngine
import io.meethour.starterkit.api.KitApi
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.api.kitHttpClient
import io.meethour.starterkit.api.normaliseBase
import io.meethour.starterkit.api.resolveApiBase
import io.meethour.starterkit.kit.Catalog
import io.meethour.starterkit.kit.Kit
import io.meethour.starterkit.kit.KitConfig
import io.meethour.starterkit.kit.KitPayments
import io.meethour.starterkit.kit.Payments
import io.meethour.starterkit.kit.kitFromServer
import io.meethour.starterkit.kit.parseCatalog
import io.meethour.starterkit.kit.parseKitConfig
import io.meethour.starterkit.kit.resolveKit
import io.meethour.starterkit.kit.resolvePayments
import io.meethour.starterkit.platform.KitPlatform
import io.meethour.starterkit.storage.KitStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

enum class ServerState { Loading, Ok, Unreachable, Error }

/** What the screens read (LocalKit). */
data class KitState(
    val kit: Kit,
    /** Where the theme and texts come from right now: the kit server, or the copy packed in the app. */
    val fromServer: Boolean = false,
    /** True once the kit server answered (or did not, within a moment): screens show the server's theme from then on. */
    val booted: Boolean = false,
    /** demo or live, once the kit server said so. */
    val mode: String? = null,
    val hostCodeHint: String? = null,
    /** GET /api/kit/config payments (contract 1.1), null when the use case takes none. */
    val serverPayments: Payments? = null,
    val server: ServerState = ServerState.Loading,
    val serverError: KitApiError? = null,
    /** The signed-in host code; null when signed out. */
    val hostCode: String? = null,
    val hostCodeLoaded: Boolean = true,
) {
    /** Payments of this use case: the server's answer once it came, before that worked out from the use case. */
    val payments: KitPayments? get() = resolvePayments(kit.useCase, serverPayments, server == ServerState.Ok)
}

class KitModel(
    val platform: KitPlatform,
    engine: HttpClientEngine? = null,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main),
    /** How long the first screen waits for the kit server before it shows the packed kit. */
    bootDelayMs: Long = 1500,
) {
    val store = KitStore(platform.secure)
    val catalog: Catalog = parseCatalog(platform.bundledCatalog())
    val config: KitConfig = parseKitConfig(platform.bundledConfig())
    private val client = kitHttpClient(engine)

    /** kit.config.json "apiUrl" (your computer's address for a phone), else the emulator's / simulator's host on "apiPort". */
    val defaultApiBase: String = resolveApiBase(config.apiUrl, config.apiPort, platform.localHost)

    var apiBase: String by mutableStateOf(store.getApiBase() ?: defaultApiBase)
        private set
    var api: KitApi by mutableStateOf(KitApi(apiBase, client))
        private set

    var state by mutableStateOf(KitState(kit = resolveKit(catalog, config), hostCode = store.getHostCode()))
        private set

    val meetings get() = platform.meetings

    init {
        // Do not keep the first screen waiting for a server that is down: after a moment, show the packed kit.
        scope.launch {
            delay(bootDelayMs)
            state = state.copy(booted = true)
        }
    }

    /** Asks the kit server which kit this is (at start and whenever the app comes back to the front). */
    fun refreshServer() {
        scope.launch { loadServer() }
    }

    /** GET /api/kit/config: the server's theme, use case, name, mode and payments win over the packed copy. */
    suspend fun loadServer() {
        state = try {
            val answer = api.config()
            val fromServer = kitFromServer(answer.theme, answer.useCase, answer.appName)
            state.copy(
                kit = fromServer ?: state.kit,
                fromServer = fromServer != null || state.fromServer,
                mode = if (answer.mode == "live") "live" else "demo",
                hostCodeHint = answer.hostCodeHint,
                serverPayments = answer.payments,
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
        store.setHostCode(clean)
        state = state.copy(hostCode = clean, hostCodeLoaded = true)
    }

    fun signOut() {
        store.clearHostCode()
        state = state.copy(hostCode = null)
    }

    /** Settings: another kit server address (null: back to kit.config.json's). Asks the new server at once. */
    fun useServer(url: String?) {
        val clean = url?.let { normaliseBase(it) }?.takeIf { it.isNotEmpty() }
        if (clean == null || clean == defaultApiBase) store.clearApiBase() else store.setApiBase(clean)
        apiBase = clean ?: defaultApiBase
        api = KitApi(apiBase, client)
        state = state.copy(server = ServerState.Loading, serverError = null)
        refreshServer()
    }
}
