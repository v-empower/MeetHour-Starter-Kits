package io.meethour.starterkit

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.meethour.starterkit.api.KitApiError
import io.meethour.starterkit.meeting.MeetHourOptions
import io.meethour.starterkit.meeting.MeetingState
import io.meethour.starterkit.meeting.Meetings
import io.meethour.starterkit.platform.KitPlatform
import io.meethour.starterkit.storage.MemoryValues
import io.meethour.starterkit.storage.SecureValues
import io.meethour.starterkit.ui.KitModel
import io.meethour.starterkit.ui.ServerState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FakeMeetings : Meetings {
    val launched = mutableListOf<MeetHourOptions>()
    var hungUp = 0
    override val state: StateFlow<MeetingState> = MutableStateFlow(MeetingState())
    override fun launch(options: MeetHourOptions): Long { launched += options; return launched.size.toLong() }
    override fun hangUp() { hungUp++ }
    override val view: (@Composable (Modifier) -> Unit)? = null
}

class FakePlatform(private val config: String = """{"theme":"clinic","useCase":"telehealth","apiPort":3930}""") : KitPlatform {
    override val os = "android"
    override val localHost = "10.0.2.2"
    override val secure: SecureValues = MemoryValues()
    override val meetings = FakeMeetings()
    val opened = mutableListOf<String>()
    override fun bundledConfig() = config
    override fun bundledCatalog() = readKitFile("kit/catalog.json")
    override fun openUrl(url: String): Boolean { opened += url; return true }
}

/** The app state: the packed kit first, the kit server's kit once it answers, the host sign-in, the server address. */
class KitModelTest {
    @Test
    fun startsWithThePackedKitAndFollowsTheServer() = runTest {
        val server = FakeKitServer(TestKit.catalog).apply { theme = "yoga"; useCase = "classroom" }
        val model = KitModel(FakePlatform(), server.engine, backgroundScope)
        assertEquals("clinic", model.state.kit.theme.key)
        assertEquals("http://10.0.2.2:3930", model.apiBase)
        assertEquals(ServerState.Loading, model.state.server)
        model.loadServer()
        assertEquals(ServerState.Ok, model.state.server)
        assertEquals("yoga", model.state.kit.theme.key)
        assertEquals("classroom", model.state.kit.useCase.key)
        assertTrue(model.state.fromServer)
        assertEquals("demo", model.state.mode)
        assertEquals("demo", model.state.hostCodeHint)
        assertNull(model.state.payments)
        assertEquals("http://10.0.2.2:3930/api/kit/config", server.calls.last().url)
    }

    @Test
    fun readsPaymentsFromTheServer() = runTest {
        val server = FakeKitServer(TestKit.catalog).apply { useCase = "paid-sessions" }
        val model = KitModel(FakePlatform(), server.engine, backgroundScope)
        model.loadServer()
        assertEquals("test", model.state.payments?.provider)
        assertEquals("booking", model.state.payments?.mode)
        assertEquals(2500L, model.state.payments?.price)
    }

    @Test
    fun keepsThePackedKitWhenTheServerIsDown() = runTest {
        val model = KitModel(FakePlatform(), TableServer(mapOf("/api/kit/config" to kotlinx.io.IOException("refused"))).engine, backgroundScope)
        model.loadServer()
        assertEquals(ServerState.Unreachable, model.state.server)
        assertEquals("network", model.state.serverError?.code)
        assertEquals("clinic", model.state.kit.theme.key)
        assertTrue(model.state.booted)
        assertFalse(model.state.fromServer)
    }

    @Test
    fun signsTheHostInAndOut() = runTest {
        val server = FakeKitServer(TestKit.catalog)
        val platform = FakePlatform()
        val model = KitModel(platform, server.engine, backgroundScope)
        model.signIn(" demo ")
        assertEquals("demo", model.state.hostCode)
        assertEquals("demo", platform.secure.get("kit.hostCode"))
        assertEquals("""{"code":"demo"}""", server.calls.last().body)
        // A new model (the app started again) finds the code on the device.
        assertEquals("demo", KitModel(platform, server.engine, backgroundScope).state.hostCode)
        model.signOut()
        assertNull(model.state.hostCode)
        assertNull(platform.secure.get("kit.hostCode"))

        val wrong = KitModel(FakePlatform(), TableServer(mapOf("/api/kit/host/login" to (401 to """{"error":"host_auth","message":"Wrong code."}"""))).engine, backgroundScope)
        assertEquals("host_auth", assertFailsWith<KitApiError> { wrong.signIn("nope") }.code)
        assertNull(wrong.state.hostCode)
    }

    @Test
    fun usesAnotherServerFromSettingsAndGoesBack() = runTest {
        val server = FakeKitServer(TestKit.catalog)
        val platform = FakePlatform("""{"theme":"clinic","useCase":"telehealth","apiUrl":"http://192.168.1.20:3930"}""")
        val model = KitModel(platform, server.engine, backgroundScope)
        assertEquals("http://192.168.1.20:3930", model.apiBase)
        model.useServer("10.0.0.5:3930/")
        assertEquals("http://10.0.0.5:3930", model.apiBase)
        assertEquals("http://10.0.0.5:3930", model.api.baseUrl)
        assertEquals("http://10.0.0.5:3930", KitModel(platform, server.engine, backgroundScope).apiBase)
        model.useServer(null)
        assertEquals("http://192.168.1.20:3930", model.apiBase)
        assertNull(platform.secure.get("kit.apiBase"))
    }
}
