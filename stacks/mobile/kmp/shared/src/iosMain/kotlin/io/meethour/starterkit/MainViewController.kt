// The iOS app's screen: the shared Compose app in a UIViewController (iosApp/MeetHourKit/MeetHourKitApp.swift shows it).
package io.meethour.starterkit

import androidx.compose.ui.uikit.OnFocusBehavior
import androidx.compose.ui.window.ComposeUIViewController
import io.meethour.starterkit.platform.IosPlatform
import io.meethour.starterkit.ui.KitApp
import io.meethour.starterkit.ui.KitModel
import platform.UIKit.UIViewController

private val model by lazy { KitModel(IosPlatform()) }

fun MainViewController(): UIViewController = ComposeUIViewController(
    configure = {
        // The screens make room for the keyboard themselves (imePadding): the window does not move up with it.
        onFocusBehavior = OnFocusBehavior.DoNothing
    },
) { KitApp(model) }
