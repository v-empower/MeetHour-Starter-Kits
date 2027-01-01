package io.meethour.starterkit

import io.meethour.starterkit.kit.Catalog
import io.meethour.starterkit.kit.parseCatalog
import java.io.File

/** The kit's catalog (kit/catalog.json, written by the kit generator), read like the app reads it. */
object TestKit {
    val root: File = File(System.getProperty("kit.root") ?: "..")
    val catalog: Catalog by lazy {
        val file = File(root, "kit/catalog.json")
        check(file.isFile) { "kit/catalog.json is missing: run node scripts/create-kit.mjs --in-place --stack android-kotlin" }
        parseCatalog(file.readText())
    }
    fun resource(name: String): String = TestKit::class.java.classLoader!!.getResource(name)!!.readText()
}
