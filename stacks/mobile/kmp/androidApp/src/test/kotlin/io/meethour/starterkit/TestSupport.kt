package io.meethour.starterkit

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.meethour.starterkit.kit.Catalog
import io.meethour.starterkit.kit.parseCatalog
import io.meethour.starterkit.meeting.MeetHourOptions
import io.meethour.starterkit.meeting.MeetingState
import io.meethour.starterkit.meeting.Meetings
import io.meethour.starterkit.platform.KitPlatform
import io.meethour.starterkit.storage.MemoryValues
import io.meethour.starterkit.storage.SecureValues
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.io.File

/** The app's folder (mobile/): kit/catalog.json and kit.config.json, as the app packs them. */
object TestKit {
    private val root = File(System.getProperty("kit.root") ?: ".")
    val catalogJson: String by lazy { File(root, "kit/catalog.json").readText() }
    val catalog: Catalog by lazy { parseCatalog(catalogJson) }

    /** The My brand kit the tests use. */
    val brand: JsonObject = buildJsonObject {
        put("name", "Acme Care")
        putJsonObject("colors") { put("primary", "#7c3aed"); put("primary_hover", "#6d28d9"); put("dark", "#2e1065"); put("accent", "#f97316") }
        putJsonObject("texts") { put("text1", "Care from Acme, wherever you are") }
    }
}

/** The meeting as the tests see it: the options it was opened with, and hang-ups. */
class FakeMeetings : Meetings {
    val launched = mutableListOf<MeetHourOptions>()
    var hungUp = 0
    override val state: StateFlow<MeetingState> = MutableStateFlow(MeetingState())
    override fun launch(options: MeetHourOptions): Long { launched += options; return launched.size.toLong() }
    override fun hangUp() { hungUp++ }
    override val view: (@Composable (Modifier) -> Unit)? = null
}

class FakePlatform : KitPlatform {
    override val os = "android"
    override val localHost = "10.0.2.2"
    override val secure: SecureValues = MemoryValues()
    override val meetings = FakeMeetings()
    val opened = mutableListOf<String>()
    override fun bundledConfig() = """{"theme":"clinic","useCase":"telehealth","apiPort":3930}"""
    override fun bundledCatalog() = TestKit.catalogJson
    override fun openUrl(url: String): Boolean { opened += url; return true }
}
