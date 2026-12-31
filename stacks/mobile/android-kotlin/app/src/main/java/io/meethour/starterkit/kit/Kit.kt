// The kit this app is: theme and use case from kit.config.json, read from kit/catalog.json (the 22 Meet Hour dashboard
// themes and the use cases with their texts). Both files are written by the kit generator (scripts/create-kit.mjs) and
// packed into the app as assets. The bundled copy renders the first screen at once; the kit server's /api/kit/config
// replaces it when it answers, so the app always follows the backend's theme and use case (KIT_THEME / KIT_USE_CASE).
package io.meethour.starterkit.kit

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject

data class Kit(val theme: Theme, val useCase: UseCase, val appName: String)

private fun isEmpty(v: JsonElement): Boolean = when (v) {
    is JsonNull -> true
    is JsonArray -> v.isEmpty()
    is JsonPrimitive -> v.isString && v.content.isEmpty()
    else -> false
}

/** The theme: the customer's own brand ("my-brand" kits, on the corporate theme) or one of the 22 dashboard themes. */
fun resolveTheme(catalog: Catalog, config: KitConfig): Theme {
    val key = config.theme?.takeIf { it.isNotEmpty() } ?: "clinic"
    if (key == "my-brand" && config.brand != null) {
        val base = catalog.themes.firstOrNull { it.key == "corporate" } ?: catalog.themes.first()
        val baseJson = KitJson.encodeToJsonElement(base).jsonObject
        val brand = config.brand
        val texts = baseJson["texts"]!!.jsonObject.toMutableMap()
        (brand["texts"] as? JsonObject)?.forEach { (k, v) -> if (!isEmpty(v)) texts[k] = v }
        val merged = baseJson.toMutableMap().apply {
            putAll(brand)
            put("key", JsonPrimitive("my-brand"))
            put("texts", JsonObject(texts))
        }
        return runCatching { KitJson.decodeFromJsonElement<Theme>(JsonObject(merged)) }.getOrDefault(base)
    }
    return catalog.themes.firstOrNull { it.key == key } ?: catalog.themes.firstOrNull { it.key == "clinic" } ?: catalog.themes.first()
}

fun resolveUseCase(catalog: Catalog, config: KitConfig, theme: Theme): UseCase {
    val key = config.useCase?.takeIf { it.isNotEmpty() } ?: theme.defaultUseCase?.takeIf { it.isNotEmpty() } ?: "telehealth"
    return catalog.useCases[key] ?: catalog.useCases.getValue("telehealth")
}

fun resolveAppName(config: KitConfig, theme: Theme): String {
    val brandName = (config.brand?.get("name") as? JsonPrimitive)?.content
    return config.appName?.takeIf { it.isNotEmpty() }
        ?: brandName?.takeIf { config.theme == "my-brand" && it.isNotEmpty() }
        ?: theme.name
}

fun resolveKit(catalog: Catalog, config: KitConfig): Kit {
    val theme = resolveTheme(catalog, config)
    return Kit(theme, resolveUseCase(catalog, config, theme), resolveAppName(config, theme))
}

/** The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}. */
fun vars(u: UseCase): Map<String, Any> = mapOf(
    "noun" to u.session.noun,
    "nounPlural" to u.session.nounPlural,
    "host" to u.hostLabel.lowercase(),
    "guest" to u.guestLabel.lowercase(),
)

/** A fill() bound to a use case: fill("Book a {noun}") → "Book a visit". */
fun makeFill(u: UseCase): (String?, Map<String, Any>) -> String {
    val base = vars(u)
    return { text, extra -> fillWith(text, base + extra) }
}

/** Where "Book" leads: the booking screen, or the host screen for kits without public booking. */
fun hasBooking(u: UseCase): Boolean = u.flow == "queue" || "book" in u.pages

/** Bookings of this use case are paid before joining (contract 1.1 payment.mode "booking"). */
fun paidBookings(u: UseCase): Boolean = u.payment?.mode == "booking"

/** This use case sells products (live shopping, fundraising). */
fun sellsProducts(u: UseCase): Boolean = u.payment?.mode == "products"

/** The theme photo: served by the kit's web app (`<api>/themes/<key>.jpg`), or a full URL from a my-brand kit. */
fun photoUrl(theme: Theme, apiBase: String): String? {
    val photo = theme.photo
    if (photo.isEmpty()) return null
    if (Regex("^https?://").containsMatchIn(photo)) return photo
    return "${apiBase.trimEnd('/')}/${photo.trimStart('/')}"
}

/**
 * The kit as the kit server describes it (GET /api/kit/config: theme, useCase, appName), or null when the answer is not
 * a usable kit (an older or different server). The server's answer wins over the bundled copy.
 */
fun kitFromServer(theme: JsonObject?, useCase: JsonObject?, appName: String?): Kit? {
    if (theme == null || useCase == null) return null
    val colors = theme["colors"] as? JsonObject
    if ((colors?.get("primary") as? JsonPrimitive)?.content.isNullOrEmpty() || theme["texts"] !is JsonObject ||
        (theme["key"] as? JsonPrimitive)?.content.isNullOrEmpty()
    ) return null
    if (useCase["copy"] !is JsonObject || (useCase["flow"] as? JsonPrimitive)?.content.isNullOrEmpty() || useCase["session"] !is JsonObject) return null
    val t = runCatching { KitJson.decodeFromJsonElement<Theme>(theme) }.getOrNull() ?: return null
    val u = runCatching { KitJson.decodeFromJsonElement<UseCase>(useCase) }.getOrNull() ?: return null
    return Kit(t, u, appName?.takeIf { it.isNotEmpty() } ?: t.name.ifEmpty { "Meet Hour" })
}

fun parseCatalog(json: String): Catalog = KitJson.decodeFromString(Catalog.serializer(), json)

fun parseKitConfig(json: String): KitConfig = runCatching { KitJson.decodeFromString(KitConfig.serializer(), json) }.getOrDefault(KitConfig())
