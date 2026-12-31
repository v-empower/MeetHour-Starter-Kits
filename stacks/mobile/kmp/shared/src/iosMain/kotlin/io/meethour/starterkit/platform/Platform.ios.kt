// iOS pieces of the shared app: images (Skia), the device's clock format, reduced motion, the kit files bundled in the
// app, the Keychain store and the system browser (Safari).
package io.meethour.starterkit.platform

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toComposeImageBitmap
import io.meethour.starterkit.meeting.IosMeetings
import io.meethour.starterkit.meeting.Meetings
import io.meethour.starterkit.storage.SecureValues
import kotlinx.cinterop.BetaInteropApi
import kotlinx.cinterop.ExperimentalForeignApi
import org.jetbrains.skia.Image
import platform.Foundation.NSBundle
import platform.Foundation.NSDate
import platform.Foundation.NSDateFormatter
import platform.Foundation.NSDateFormatterNoStyle
import platform.Foundation.NSDateFormatterShortStyle
import platform.Foundation.NSString
import platform.Foundation.NSURL
import platform.Foundation.NSUTF8StringEncoding
import platform.Foundation.dateWithTimeIntervalSince1970
import platform.Foundation.stringWithContentsOfFile
import platform.UIKit.UIAccessibilityIsReduceMotionEnabled
import platform.UIKit.UIApplication

actual fun decodeImage(bytes: ByteArray): ImageBitmap? = runCatching { Image.makeFromEncoded(bytes).toComposeImageBitmap() }.getOrNull()

actual fun formatLocalClock(epochMillis: Long): String {
    val f = NSDateFormatter()
    f.timeStyle = NSDateFormatterShortStyle
    f.dateStyle = NSDateFormatterNoStyle
    return f.stringFromDate(NSDate.dateWithTimeIntervalSince1970(epochMillis / 1000.0))
}

@Composable
actual fun reduceMotion(): Boolean = UIAccessibilityIsReduceMotionEnabled()

@Composable
actual fun PlatformBackHandler(enabled: Boolean, onBack: () -> Unit) = Unit

@Composable
actual fun SystemBarIcons(darkBackground: Boolean) = Unit

/** The iOS app's platform: kit.config.json and kit/catalog.json from the app bundle, the Keychain, Safari. */
@OptIn(ExperimentalForeignApi::class, BetaInteropApi::class)
class IosPlatform(override val meetings: Meetings = IosMeetings()) : KitPlatform {
    override val os = "ios"
    override val localHost = "localhost"
    override val secure: SecureValues = KeychainValues()

    private fun bundled(path: String): String {
        val full = (NSBundle.mainBundle.resourcePath ?: "") + "/" + path
        return NSString.stringWithContentsOfFile(full, NSUTF8StringEncoding, null)
            ?: error("$path is missing from the app. Build the app from Xcode (its \"Kit files\" build phase copies mobile/kit.config.json and mobile/kit/catalog.json).")
    }

    override fun bundledConfig(): String = bundled("kit.config.json")

    override fun bundledCatalog(): String = bundled("kit/catalog.json")

    override fun openUrl(url: String): Boolean {
        val nsUrl = NSURL.URLWithString(url) ?: return false
        val app = UIApplication.sharedApplication
        if (!app.canOpenURL(nsUrl)) return false
        app.openURL(nsUrl, options = emptyMap<Any?, Any>(), completionHandler = null)
        return true
    }
}
