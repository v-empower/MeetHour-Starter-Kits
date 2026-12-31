// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons), from
// assets/feather.json (path data on a 24x24 grid, drawn with a 2px round stroke like the web kit's SVGs).
package io.meethour.starterkit.ui

import android.content.Context
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.foundation.layout.size
import androidx.compose.ui.unit.dp
import io.meethour.starterkit.kit.KitJson
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

object Feather {
    private var paths: Map<String, String>? = null
    private val vectors = HashMap<String, ImageVector>()

    @Synchronized
    private fun load(context: Context): Map<String, String> = paths ?: run {
        val json = context.assets.open("feather.json").bufferedReader().use { it.readText() }
        val icons = KitJson.parseToJsonElement(json).jsonObject["icons"] as? JsonObject ?: JsonObject(emptyMap())
        icons.mapValues { (_, v) -> (v as? JsonPrimitive)?.content.orEmpty() }.also { paths = it }
    }

    /** The icon by its Feather name ("heart", "book-open" ...), a circle when unknown. */
    @Synchronized
    fun vector(context: Context, name: String): ImageVector {
        val all = load(context)
        val key = if (name in all) name else "circle"
        return vectors.getOrPut(key) {
            ImageVector.Builder(name = key, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
                .addPath(
                    pathData = PathParser().parsePathString(all[key].orEmpty()).toNodes(),
                    fill = null,
                    stroke = SolidColor(Color.Black),
                    strokeLineWidth = 2f,
                    strokeLineCap = StrokeCap.Round,
                    strokeLineJoin = StrokeJoin.Round,
                )
                .build()
        }
    }
}

/** A Feather icon in the theme's text colour (or [color]); [label] makes it readable by screen readers. */
@Composable
fun KitIcon(name: String, modifier: Modifier = Modifier, size: Dp = 22.dp, color: Color? = null, label: String? = null) {
    val context = LocalContext.current
    val tint = color ?: LocalKit.current.t.text
    val m = modifier.size(size)
    Icon(
        imageVector = Feather.vector(context, name),
        contentDescription = label,
        tint = tint,
        modifier = if (label == null) m.clearAndSetSemantics { } else m,
    )
}
