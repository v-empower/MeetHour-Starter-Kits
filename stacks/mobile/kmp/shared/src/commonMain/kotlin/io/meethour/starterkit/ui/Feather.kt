// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons), drawn from
// FEATHER_PATHS (path data on a 24x24 grid) with a 2px round stroke like the web kit's SVGs.
package io.meethour.starterkit.ui

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

object Feather {
    private val vectors = HashMap<String, ImageVector>()

    fun has(name: String): Boolean = name in FEATHER_PATHS

    /** The icon by its Feather name ("heart", "book-open" ...), a circle when unknown. */
    fun vector(name: String): ImageVector {
        val key = if (name in FEATHER_PATHS) name else "circle"
        return vectors.getOrPut(key) {
            ImageVector.Builder(name = key, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
                .addPath(
                    pathData = PathParser().parsePathString(FEATHER_PATHS[key].orEmpty()).toNodes(),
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
    val tint = color ?: LocalKit.current.t.text
    val m = modifier.size(size)
    Icon(
        imageVector = Feather.vector(name),
        contentDescription = label,
        tint = tint,
        modifier = if (label == null) m.clearAndSetSemantics { } else m,
    )
}
