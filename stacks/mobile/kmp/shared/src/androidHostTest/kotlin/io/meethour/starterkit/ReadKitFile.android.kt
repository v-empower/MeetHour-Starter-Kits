package io.meethour.starterkit

import java.io.File

actual fun readKitFile(path: String): String {
    val root = System.getProperty("kit.root") ?: "."
    return File(root, path).readText()
}
