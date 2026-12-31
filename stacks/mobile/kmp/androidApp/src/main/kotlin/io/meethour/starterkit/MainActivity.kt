// The app's one activity: edge-to-edge, the shared Compose screens (shared/: KitApp). Meetings open in the Meet Hour
// SDK's own activity (AndroidMeetings).
package io.meethour.starterkit

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import io.meethour.starterkit.ui.KitApp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val model = (application as KitApplication).model
        setContent { KitApp(model) }
    }
}
