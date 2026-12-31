// The meeting on iOS: the Meet Hour iOS SDK's MeetHourView (CocoaPods MeetHourSDK, used from Kotlin through the Kotlin
// CocoaPods plugin) inside the kit's meeting stage, under the kit's bar. It joins with the options of the kit API's join
// answer (room, token, passcode, server https://<domain>, display name, feature flags, pre-join page) and reports
// joined / ended through its delegate.
package io.meethour.starterkit.meeting

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.UIKitInteropInteractionMode
import androidx.compose.ui.viewinterop.UIKitInteropProperties
import androidx.compose.ui.viewinterop.UIKitView
import cocoapods.MeetHourSDK.MeetHourConferenceOptions
import cocoapods.MeetHourSDK.MeetHourUserInfo
import cocoapods.MeetHourSDK.MeetHourView
import cocoapods.MeetHourSDK.MeetHourViewDelegateProtocol
import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import platform.CoreGraphics.CGRectMake
import platform.Foundation.NSURL
import platform.darwin.NSObject
import platform.darwin.dispatch_async
import platform.darwin.dispatch_get_main_queue

@OptIn(ExperimentalForeignApi::class)
class IosMeetings : Meetings {
    private val _state = MutableStateFlow(MeetingState())
    override val state: StateFlow<MeetingState> = _state.asStateFlow()
    private var counter = 0L
    private var options: MeetHourOptions? = null
    private var meetingView: MeetHourView? = null

    /** The SDK's delegate (MeetHourView keeps it weakly, so it lives here). */
    private val delegate = object : NSObject(), MeetHourViewDelegateProtocol {
        override fun conferenceJoined(data: Map<Any?, *>?) {
            onMain { _state.value = _state.value.copy(joined = true) }
        }

        override fun conferenceTerminated(data: Map<Any?, *>?) {
            val error = data?.get("error")?.toString()?.takeIf { it.isNotBlank() && it != "<null>" }
            onMain {
                _state.value = _state.value.copy(ended = true, error = error)
                release()
            }
        }
    }

    private fun onMain(block: () -> Unit) = dispatch_async(dispatch_get_main_queue()) { block() }

    override fun launch(options: MeetHourOptions): Long {
        release()
        this.options = options
        val id = ++counter
        _state.value = MeetingState(launchId = id)
        return id
    }

    override fun hangUp() {
        meetingView?.hangUp()
        release()
    }

    private fun release() {
        meetingView?.delegate = null
        meetingView = null
    }

    /** The meeting view for the options of the last launch, joined as soon as it is made. */
    private fun makeView(): MeetHourView {
        meetingView?.let { return it }
        val o = options ?: error("launch() first")
        val view = MeetHourView(frame = CGRectMake(0.0, 0.0, 0.0, 0.0))
        view.delegate = delegate
        view.join(sdkOptions(o))
        meetingView = view
        return view
    }

    override val view: @Composable (Modifier) -> Unit = { modifier ->
        UIKitView(
            factory = { makeView() },
            modifier = modifier,
            // The SDK's own buttons and gestures get the touches inside its view.
            properties = UIKitInteropProperties(interactionMode = UIKitInteropInteractionMode.NonCooperative, isNativeAccessibilityEnabled = true),
        )
    }

    companion object {
        /** The SDK's options: server https://<domain>, room = meetingId, token = jwt, passcode, name, feature flags. */
        fun sdkOptions(o: MeetHourOptions): MeetHourConferenceOptions = MeetHourConferenceOptions.fromBuilder { b ->
            if (b == null) return@fromBuilder
            b.serverURL = NSURL.URLWithString(o.serverUrl)
            b.room = o.room
            b.token = o.token.ifEmpty { null }
            b.pcode = o.pcode.ifEmpty { null }
            b.subject = o.subject
            b.userInfo = MeetHourUserInfo(displayName = o.displayName, andEmail = o.email, andAvatar = null)
            b.welcomePageEnabled = false
            b.prejoinPageEnabled = o.prejoinPageEnabled
            b.disableInviteFunctions = o.disableInviteFunctions
            o.audioMuted?.let { b.audioMuted = it }
            o.videoMuted?.let { b.videoMuted = it }
            for ((flag, on) in o.featureFlags) b.setFeatureFlag(flag, withBoolean = on)
        }
    }
}
