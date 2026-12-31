// The iOS app's screen: the shared Compose app in a UIViewController (iosApp/iosApp/ContentView.swift shows it).
package io.meethour.starterkit

import androidx.compose.ui.window.ComposeUIViewController
import io.meethour.starterkit.platform.IosPlatform
import io.meethour.starterkit.ui.KitApp
import io.meethour.starterkit.ui.KitModel
import platform.UIKit.UIViewController

private val model by lazy { KitModel(IosPlatform()) }

fun MainViewController(): UIViewController = ComposeUIViewController { KitApp(model) }
