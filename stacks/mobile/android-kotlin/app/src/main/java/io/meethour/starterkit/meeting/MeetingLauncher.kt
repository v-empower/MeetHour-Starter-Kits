// Opens a meeting with the Meet Hour Android SDK (go.meethour.io.react:meet-hour-sdk): MeetHourActivity, the SDK's own
// full-screen meeting, with the options from the kit API's join answer (JoinOptions.kt). The SDK reports what happens
// through local broadcasts; the visit screen watches [state] and shows the app's ended screen when the meeting closes.
// The Meet Hour SDK sends and receives its events with LocalBroadcastManager (deprecated in AndroidX, still how the SDK talks).
@file:Suppress("DEPRECATION")

package io.meethour.starterkit.meeting

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.localbroadcastmanager.content.LocalBroadcastManager
import go.meethour.io.MeetHourSDK.android.BroadcastEvent
import go.meethour.io.MeetHourSDK.android.BroadcastIntentHelper
import go.meethour.io.MeetHourSDK.android.MeetHourActivity
import go.meethour.io.MeetHourSDK.android.MeetHourConferenceOptions
import go.meethour.io.MeetHourSDK.android.MeetHourUserInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.net.URL

/** The meeting opened last: joined, or ended (with the SDK's error text when it could not connect). */
data class MeetingState(val launchId: Long = 0, val joined: Boolean = false, val ended: Boolean = false, val error: String? = null)

object MeetingLauncher {
    private val _state = MutableStateFlow(MeetingState())
    val state: StateFlow<MeetingState> = _state.asStateFlow()
    private var registered = false

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val event = intent?.let { runCatching { BroadcastEvent(it) }.getOrNull() } ?: return
            val current = _state.value
            when (event.type) {
                BroadcastEvent.Type.CONFERENCE_JOINED -> _state.value = current.copy(joined = true)
                BroadcastEvent.Type.CONFERENCE_TERMINATED ->
                    _state.value = current.copy(ended = true, error = event.data?.get("error")?.toString()?.takeIf { it.isNotBlank() && it != "null" })
                BroadcastEvent.Type.READY_TO_CLOSE -> _state.value = current.copy(ended = true)
                else -> Unit
            }
        }
    }

    private fun register(context: Context) {
        if (registered) return
        val filter = IntentFilter()
        for (type in listOf(BroadcastEvent.Type.CONFERENCE_JOINED, BroadcastEvent.Type.CONFERENCE_TERMINATED, BroadcastEvent.Type.READY_TO_CLOSE)) {
            filter.addAction(type.action)
        }
        LocalBroadcastManager.getInstance(context.applicationContext).registerReceiver(receiver, filter)
        registered = true
    }

    /** The SDK's options: server https://<domain>, room = meetingId, token = jwt, passcode, name, feature flags. */
    fun sdkOptions(options: MeetHourOptions): MeetHourConferenceOptions {
        val user = MeetHourUserInfo().apply {
            displayName = options.displayName
            options.email?.let { email = it }
        }
        val builder = MeetHourConferenceOptions.Builder()
            .setServerURL(URL(options.serverUrl))
            .setRoom(options.room)
            .setUserInfo(user)
            .setPrejoinPageEnabled(options.prejoinPageEnabled)
            .setDisableInviteFunctions(options.disableInviteFunctions)
            .setWelcomePageEnabled(false)
        if (options.token.isNotEmpty()) builder.setToken(options.token)
        if (options.pcode.isNotEmpty()) builder.setPcode(options.pcode)
        options.subject?.let { builder.setSubject(it) }
        for ((flag, on) in options.featureFlags) builder.setFeatureFlag(flag, on)
        return builder.build()
    }

    /** Opens the meeting; returns the id [state] carries for it. */
    fun launch(context: Context, options: MeetHourOptions): Long {
        register(context)
        val id = System.nanoTime()
        _state.value = MeetingState(launchId = id)
        MeetHourActivity.launch(context, sdkOptions(options))
        return id
    }

    /** Leaves the meeting (the same as its own hang-up button). */
    fun hangUp(context: Context) {
        runCatching { LocalBroadcastManager.getInstance(context.applicationContext).sendBroadcast(BroadcastIntentHelper.buildHangUpIntent()) }
    }
}
