// Shared screen pieces: the header's brand mark and host button, the home banner with the theme photo, remote images,
// and polling while a screen is in front.
package io.meethour.starterkit.ui

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import io.meethour.starterkit.kit.heroGradient
import io.meethour.starterkit.kit.photoUrl
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

/** The brand mark (theme icon or my-brand logo on the primary colour) with the app name. */
@Composable
fun Brand() {
    val kit = LocalKit.current
    val t = kit.t
    val logo = kit.theme.logo?.takeIf { it.isNotBlank() }
    val logoImage = remoteImage(logo)
    Row(
        Modifier.widthIn(max = 240.dp).semantics(mergeDescendants = true) { heading(); contentDescription = kit.appName },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.size(32.dp).clip(RoundedCornerShape(9.dp)).background(t.primary), contentAlignment = Alignment.Center) {
            if (logoImage != null) Image(logoImage, null, Modifier.size(32.dp).background(Color.White), contentScale = ContentScale.Fit)
            else KitIcon(kit.theme.icon, size = 18.dp, color = t.onPrimary)
        }
        Text(kit.appName, color = t.text, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(fontSize = 17.sp, fontWeight = FontWeight.Bold))
    }
}

/** The header button to the host dashboard ("Clinician"). */
@Composable
fun HostButton() {
    val kit = LocalKit.current
    val t = kit.t
    val router = LocalRouter.current
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val shape = RoundedCornerShape(10.dp)
    Row(
        Modifier
            .clip(shape)
            .background(if (pressed) t.surface else t.card)
            .border(1.dp, t.border, shape)
            .clickable(interactionSource = interaction, indication = null, role = Role.Button) { router.push(Routes.HOST) }
            .semantics(mergeDescendants = true) { contentDescription = "${kit.useCase.hostLabel} dashboard" }
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        KitIcon("user", size = 16.dp, color = t.text)
        Text(kit.useCase.hostLabel, color = t.text, style = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold))
    }
}

private object Images {
    val cache = LruCache<String, ImageBitmap>(6)

    suspend fun load(url: String): ImageBitmap? = withContext(Dispatchers.IO) {
        cache.get(url)?.let { return@withContext it }
        runCatching {
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 10_000
            conn.readTimeout = 15_000
            try {
                if (conn.responseCode !in 200..299) return@runCatching null
                val bytes = conn.inputStream.use { it.readBytes() }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                var sample = 1
                while (bounds.outWidth / (sample * 2) >= 1200) sample *= 2
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
                    ?.asImageBitmap()?.also { cache.put(url, it) }
            } finally {
                conn.disconnect()
            }
        }.getOrNull()
    }
}

/** An image from a URL (null while loading or when it cannot load); [retry] changing loads it again. */
@Composable
fun remoteImage(url: String?, retry: Any? = null): ImageBitmap? {
    val image by produceState<ImageBitmap?>(initialValue = url?.let { Images.cache.get(it) }, url, retry) {
        value = url?.let { Images.load(it) }
    }
    return image
}

/**
 * The home banner: the theme photo (served by the kit's web app) under a dark wash, with the theme colours as a
 * gradient behind it, so the banner still looks right when the photo cannot load.
 */
@Composable
fun Hero(content: @Composable ColumnScope.() -> Unit) {
    val kit = LocalKit.current
    // A photo that failed while the server was down gets another chance once it answers.
    val photo = remoteImage(photoUrl(kit.theme, kit.apiBase), retry = kit.state.server)
    val gradient = heroGradient(kit.theme.colors).map { hex(it) }
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 420.dp)
            .background(Brush.linearGradient(gradient, start = Offset.Zero, end = Offset.Infinite)),
    ) {
        HeroLayers(photo)
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start = 22.dp, end = 22.dp, top = 72.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content,
        )
    }
}

@Composable
private fun BoxScope.HeroLayers(photo: ImageBitmap?) {
    if (photo != null) Image(photo, contentDescription = null, modifier = Modifier.matchParentSize(), contentScale = ContentScale.Crop)
    Box(
        Modifier.matchParentSize().background(
            Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.30f), Color.Black.copy(alpha = 0.55f), Color.Black.copy(alpha = 0.78f))),
        ),
    )
}

/**
 * Runs [task] now and then every [ms] while the screen is in front and the app is active (no polling in the background
 * or from screens further down the stack). A slow answer never overlaps the next round.
 */
@Composable
fun Polling(ms: Long, enabled: Boolean = true, task: suspend () -> Unit) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val latest by rememberUpdatedState(task)
    LaunchedEffect(lifecycle, enabled, ms) {
        if (!enabled) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                latest()
                delay(ms)
            }
        }
    }
}
