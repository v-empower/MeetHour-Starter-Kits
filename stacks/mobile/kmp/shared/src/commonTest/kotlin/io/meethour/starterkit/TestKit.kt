package io.meethour.starterkit

import io.meethour.starterkit.kit.Catalog
import io.meethour.starterkit.kit.Kit
import io.meethour.starterkit.kit.KitConfig
import io.meethour.starterkit.kit.parseCatalog
import io.meethour.starterkit.kit.resolveKit
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

/** A file of the app's folder (mobile/): kit/catalog.json, test fixtures. */
expect fun readKitFile(path: String): String

/** The catalog the app packs (kit/catalog.json, written by scripts/create-kit.mjs) and the kits made from it. */
object TestKit {
    val catalog: Catalog by lazy { parseCatalog(readKitFile("kit/catalog.json")) }

    /** The My brand kit the tests use. */
    val brand: JsonObject = buildJsonObject {
        put("name", "Acme Care")
        putJsonObject("colors") { put("primary", "#7c3aed"); put("primary_hover", "#6d28d9"); put("dark", "#2e1065"); put("accent", "#f97316") }
        putJsonObject("texts") { put("text1", "Care from Acme, wherever you are") }
    }

    val themes: List<String> by lazy { catalog.themes.map { it.key } + "my-brand" }
    val useCases: List<String> by lazy { catalog.useCases.keys.toList() }

    fun kit(theme: String, useCase: String): Kit =
        resolveKit(catalog, KitConfig(theme = theme, useCase = useCase, brand = if (theme == "my-brand") brand else null))
}
