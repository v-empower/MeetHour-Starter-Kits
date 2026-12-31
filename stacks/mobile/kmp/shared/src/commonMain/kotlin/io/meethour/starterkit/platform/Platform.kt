// What the shared app needs from Android or iOS: the kit files packed in the app, the device's private store, the
// meeting (Meet Hour SDK), the system browser, and a few screen details (back button, status bar, images, clock).
package io.meethour.starterkit.platform

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.ImageBitmap
import io.meethour.starterkit.meeting.Meetings
import io.meethour.starterkit.storage.SecureValues

interface KitPlatform {
    /** "android" or "ios". */
    val os: String

    /**
     * The computer running the emulator or simulator, as the app reaches it: "10.0.2.2" on the Android emulator,
     * "localhost" on the iOS Simulator (it shares the Mac's network).
     */
    val localHost: String

    /** kit.config.json as packed into the app (theme, use case, apiUrl, apiPort). */
    fun bundledConfig(): String

    /** kit/catalog.json as packed into the app (the 22 themes and the use cases). */
    fun bundledCatalog(): String

    val secure: SecureValues

    val meetings: Meetings

    /** Opens an https page (Stripe Checkout) in the system browser; false when there is none. */
    fun openUrl(url: String): Boolean
}

/** A PNG or JPEG as a Compose image, or null when it cannot be decoded. */
expect fun decodeImage(bytes: ByteArray): ImageBitmap?

/** "10:30" or "10:30 AM", as the device shows times. */
expect fun formatLocalClock(epochMillis: Long): String

/** True when the system asks for less motion (the waiting room's pulse stays still). */
@Composable
expect fun reduceMotion(): Boolean

/** The Android back button (nothing on iOS, where the screens have their own back arrow). */
@Composable
expect fun PlatformBackHandler(enabled: Boolean, onBack: () -> Unit)

/** Dark or light status bar icons for the screen in front (Android; iOS follows the system). */
@Composable
expect fun SystemBarIcons(darkBackground: Boolean)
