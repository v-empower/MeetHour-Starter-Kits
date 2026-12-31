package io.meethour.starterkit

import kotlinx.cinterop.BetaInteropApi
import kotlinx.cinterop.ExperimentalForeignApi
import platform.Foundation.NSProcessInfo
import platform.Foundation.NSString
import platform.Foundation.NSUTF8StringEncoding
import platform.Foundation.stringWithContentsOfFile

@OptIn(ExperimentalForeignApi::class, BetaInteropApi::class)
actual fun readKitFile(path: String): String {
    val root = NSProcessInfo.processInfo.environment["KIT_ROOT"] as? String ?: "."
    return NSString.stringWithContentsOfFile("$root/$path", NSUTF8StringEncoding, null) ?: error("$root/$path not found (set KIT_ROOT)")
}
