// The meeting, as the screens see it: open it with the SDK options of a join answer, follow it (joined, ended), leave
// it. Android opens the Meet Hour Android SDK's own meeting screen (androidApp: AndroidMeetings); iOS shows the Meet
// Hour iOS SDK's MeetHourView inside the kit's meeting stage (iosMain: IosMeetings).
package io.meethour.starterkit.meeting

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import kotlinx.coroutines.flow.StateFlow

/** The meeting opened last: joined, or ended (with the SDK's error text when it could not connect). */
data class MeetingState(val launchId: Long = 0, val joined: Boolean = false, val ended: Boolean = false, val error: String? = null)

interface Meetings {
    val state: StateFlow<MeetingState>

    /** Opens the meeting; returns the id [state] carries for it. */
    fun launch(options: MeetHourOptions): Long

    /** Leaves the meeting (the same as its own hang-up button). */
    fun hangUp()

    /** The SDK's meeting view inside the kit's stage (iOS); null when the SDK opens its own screen (Android). */
    val view: (@Composable (Modifier) -> Unit)?
}
