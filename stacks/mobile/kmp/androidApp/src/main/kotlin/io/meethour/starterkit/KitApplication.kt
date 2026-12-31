// The app process: one KitModel (the kit, the kit API client, the host sign-in) for the activity, whatever happens to it.
package io.meethour.starterkit

import android.app.Application
import io.meethour.starterkit.meeting.AndroidMeetings
import io.meethour.starterkit.platform.AndroidPlatform
import io.meethour.starterkit.ui.KitModel

class KitApplication : Application() {
    val model: KitModel by lazy { KitModel(AndroidPlatform(this, AndroidMeetings(this))) }
}
