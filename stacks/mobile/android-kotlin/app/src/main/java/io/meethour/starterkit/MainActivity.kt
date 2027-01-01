// The app's one activity: edge-to-edge Compose screens (ui/Nav.kt). Meetings open in the Meet Hour SDK's own activity.
package io.meethour.starterkit

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import io.meethour.starterkit.ui.KitApp
import io.meethour.starterkit.ui.KitModel

class MainActivity : ComponentActivity() {
    private val model: KitModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent { KitApp(model) }
    }
}
