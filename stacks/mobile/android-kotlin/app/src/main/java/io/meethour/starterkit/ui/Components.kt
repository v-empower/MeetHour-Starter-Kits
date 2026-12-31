// Building blocks in the theme's colours: the mobile versions of the web kit's .card, .btn, .badge, .alert, .chip ...
// (the same pieces as the React Native kit's src/components/ui.tsx).
package io.meethour.starterkit.ui

import android.provider.Settings
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object KitText {
    val h1 = TextStyle(fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold)
    val h2 = TextStyle(fontSize = 21.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold)
    val h3 = TextStyle(fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.SemiBold)
    val body = TextStyle(fontSize = 16.sp, lineHeight = 24.sp)
    val hint = TextStyle(fontSize = 14.sp, lineHeight = 20.sp)
    val mono = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 19.sp)
}

/** A scrolling screen in the theme's background, with room for the keyboard and the navigation bar. */
@Composable
fun KitScreen(
    modifier: Modifier = Modifier,
    padded: Boolean = true,
    scroll: ScrollState = rememberScrollState(),
    top: Dp = 0.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val t = LocalKit.current.t
    val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    Column(
        modifier = modifier
            .fillMaxSize()
            .background(t.bg)
            .imePadding()
            .verticalScroll(scroll)
            .padding(
                start = if (padded) 20.dp else 0.dp,
                end = if (padded) 20.dp else 0.dp,
                top = (if (padded) 20.dp else 0.dp) + top,
                bottom = bottom.coerceAtLeast(16.dp) + 24.dp,
            ),
        verticalArrangement = Arrangement.spacedBy(if (padded) 16.dp else 0.dp),
        content = content,
    )
}

enum class Tone { Card, Surface, Danger }

@Composable
fun KitCard(modifier: Modifier = Modifier, tone: Tone = Tone.Card, gap: Dp = 10.dp, content: @Composable ColumnScope.() -> Unit) {
    val t = LocalKit.current.t
    val bg = when (tone) { Tone.Surface -> t.surface; Tone.Danger -> t.dangerSurface; Tone.Card -> t.card }
    val border = if (tone == Tone.Danger) t.danger else t.border
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(bg, shape)
            .border(1.dp, border, shape)
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(gap),
        content = content,
    )
}

@Composable
fun H1(text: String, modifier: Modifier = Modifier, center: Boolean = false) {
    Text(text, modifier.semantics { heading() }, color = LocalKit.current.t.text, style = KitText.h1, textAlign = if (center) TextAlign.Center else null)
}

@Composable
fun H2(text: String, modifier: Modifier = Modifier, color: Color? = null) {
    Text(text, modifier.semantics { heading() }, color = color ?: LocalKit.current.t.text, style = KitText.h2)
}

@Composable
fun H3(text: String, modifier: Modifier = Modifier, color: Color? = null, maxLines: Int = Int.MAX_VALUE) {
    Text(text, modifier, color = color ?: LocalKit.current.t.text, style = KitText.h3, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
}

@Composable
fun Body(text: String, modifier: Modifier = Modifier, size: Int = 16, color: Color? = null) {
    Text(text, modifier, color = color ?: LocalKit.current.t.text, style = KitText.body.copy(fontSize = size.sp, lineHeight = (size * 1.5).sp))
}

@Composable
fun Muted(text: String, modifier: Modifier = Modifier, size: Int = 16, center: Boolean = false) {
    Text(
        text, modifier, color = LocalKit.current.t.muted, style = KitText.body.copy(fontSize = size.sp, lineHeight = (size * 1.5).sp),
        textAlign = if (center) TextAlign.Center else null,
    )
}

@Composable
fun Mono(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier, color = LocalKit.current.t.text, style = KitText.mono)
}

enum class ButtonVariant { Primary, Secondary, Ghost, OnDark }

@Composable
fun KitButton(
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: ButtonVariant = ButtonVariant.Primary,
    small: Boolean = false,
    fill: Boolean = !small,
    disabled: Boolean = false,
    busy: Boolean = false,
    icon: String? = null,
    iconRight: String? = null,
    label: String? = null,
) {
    val t = LocalKit.current.t
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val (bg, pressedBg, fg, border) = when (variant) {
        ButtonVariant.Primary -> listOf(t.primary, t.primaryHover, t.onPrimary, t.primary)
        ButtonVariant.Secondary -> listOf(Color.Transparent, t.primarySoft, t.link, t.link)
        ButtonVariant.Ghost -> listOf(t.card, t.surface, t.text, t.border)
        ButtonVariant.OnDark -> listOf(Color.Transparent, Color.White.copy(alpha = 0.14f), Color.White, Color.White)
    }
    val off = disabled || busy
    val shape = RoundedCornerShape(if (small) 10.dp else 12.dp)
    Row(
        modifier = modifier
            .then(if (fill) Modifier.fillMaxWidth() else Modifier)
            .heightIn(min = if (small) 38.dp else 48.dp)
            .alpha(if (off) 0.55f else 1f)
            .background(if (pressed) pressedBg else bg, shape)
            .border(1.dp, border, shape)
            .clickable(interactionSource = interaction, indication = null, enabled = !off, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label ?: title }
            .padding(horizontal = if (small) 12.dp else 18.dp, vertical = if (small) 6.dp else 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(18.dp), color = fg, strokeWidth = 2.dp)
        else if (icon != null) KitIcon(icon, size = if (small) 16.dp else 18.dp, color = fg)
        Text(
            title, color = fg, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
            style = TextStyle(fontSize = if (small) 14.sp else 16.sp, fontWeight = FontWeight.SemiBold),
            modifier = Modifier.weight(1f, fill = false),
        )
        if (iconRight != null && !busy) KitIcon(iconRight, size = if (small) 16.dp else 18.dp, color = fg)
    }
}

@Composable
fun Field(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    hint: String? = null,
    multiline: Boolean = false,
    password: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    onSubmit: (() -> Unit)? = null,
    maxLength: Int = Int.MAX_VALUE,
) {
    val t = LocalKit.current.t
    val shape = RoundedCornerShape(12.dp)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, color = t.text, style = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold))
        BasicTextField(
            value = value,
            onValueChange = { onValueChange(it.take(maxLength)) },
            singleLine = !multiline,
            textStyle = TextStyle(fontSize = 16.sp, color = t.text),
            cursorBrush = SolidColor(t.primary),
            visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(
                keyboardType = if (password) KeyboardType.Password else keyboardType,
                imeAction = if (multiline) ImeAction.Default else imeAction,
                autoCorrectEnabled = !(password || keyboardType == KeyboardType.Email),
            ),
            keyboardActions = KeyboardActions(onDone = { onSubmit?.invoke() }, onGo = { onSubmit?.invoke() }),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = if (multiline) 96.dp else 48.dp)
                .background(t.card, shape)
                .border(1.dp, t.border, shape)
                .semantics { contentDescription = label },
            decorationBox = { inner ->
                Box(Modifier.padding(horizontal = 12.dp, vertical = 12.dp), contentAlignment = if (multiline) Alignment.TopStart else Alignment.CenterStart) { inner() }
            },
        )
        if (hint != null) Text(hint, color = t.muted, style = KitText.hint)
    }
}

enum class BadgeTone { Neutral, Wait, Live, Plan }

@Composable
fun Badge(text: String, tone: BadgeTone = BadgeTone.Neutral) {
    val t = LocalKit.current.t
    val (bg, fg, border) = when (tone) {
        BadgeTone.Wait -> Triple(t.waitBg, t.waitText, t.waitBorder)
        BadgeTone.Live -> Triple(t.liveBg, t.liveText, t.liveBorder)
        BadgeTone.Plan -> Triple(t.planBg, t.text, t.planBorder)
        BadgeTone.Neutral -> Triple(t.surface, t.text, t.border)
    }
    Text(
        text,
        color = fg,
        style = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.SemiBold),
        modifier = Modifier
            .background(bg, CircleShape)
            .border(1.dp, border, CircleShape)
            .padding(horizontal = 10.dp, vertical = 2.dp),
    )
}

@Composable
fun KitAlert(text: String, error: Boolean = false) {
    val t = LocalKit.current.t
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .background(if (error) t.dangerSurface else t.surface, shape)
            .border(1.dp, if (error) t.danger else t.border, shape)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        KitIcon(if (error) "alert-circle" else "check-circle", Modifier.padding(top = 3.dp), size = 18.dp, color = if (error) t.dangerText else t.link)
        Text(text, color = if (error) t.dangerText else t.text, style = KitText.body, modifier = Modifier.weight(1f))
    }
}

/** A selectable pill (day, time, toolbar button). */
@Composable
fun Chip(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    sub: String? = null,
    selected: Boolean = false,
    disabled: Boolean = false,
    strike: Boolean = false,
    icon: String? = null,
    pill: Boolean = false,
    minWidth: Dp = 0.dp,
    description: String? = null,
) {
    val t = LocalKit.current.t
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val fg = if (selected) t.onPrimary else t.text
    val shape = if (pill) CircleShape else RoundedCornerShape(12.dp)
    Column(
        modifier = modifier
            .widthIn(min = minWidth)
            .defaultMinSize(minHeight = 40.dp)
            .alpha(if (disabled) 0.45f else 1f)
            .background(if (selected) t.primary else if (pressed) t.surface else t.card, shape)
            .border(1.dp, if (selected) t.primary else t.border, shape)
            .clickable(interactionSource = interaction, indication = null, enabled = !disabled, role = Role.Button, onClick = onClick)
            .semantics {
                contentDescription = description ?: (if (sub != null) "$sub $label" else label)
                this.selected = selected
            }
            .padding(horizontal = 12.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (sub != null) Text(sub, color = fg.copy(alpha = 0.85f), style = TextStyle(fontSize = 12.sp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (icon != null) KitIcon(icon, size = 14.dp, color = fg)
            Text(
                label, color = fg,
                style = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.SemiBold, textDecoration = if (strike) TextDecoration.LineThrough else null),
            )
        }
    }
}

/** A toggle row: a label (and hint) with a switch, the mobile version of the web kit's .switch. */
@Composable
fun SwitchRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit, hint: String? = null, disabled: Boolean = false) {
    val t = LocalKit.current.t
    Column {
        Row(
            Modifier
                .fillMaxWidth()
                .alpha(if (disabled) 0.55f else 1f)
                .padding(vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(label, color = t.text, style = KitText.body)
                if (hint != null) Text(hint, color = t.muted, style = KitText.hint)
            }
            Switch(
                checked = checked,
                onCheckedChange = onCheckedChange,
                enabled = !disabled,
                modifier = Modifier.semantics { contentDescription = label },
                colors = SwitchDefaults.colors(
                    checkedThumbColor = Color.White, checkedTrackColor = t.primary, checkedBorderColor = t.primary,
                    uncheckedThumbColor = Color.White, uncheckedTrackColor = t.border, uncheckedBorderColor = t.border,
                    disabledCheckedTrackColor = t.primary, disabledUncheckedTrackColor = t.border,
                    disabledCheckedThumbColor = Color.White, disabledUncheckedThumbColor = Color.White,
                ),
            )
        }
        Box(Modifier.fillMaxWidth().padding(0.dp).background(t.border).heightIn(min = 0.5.dp, max = 0.5.dp))
    }
}

/** One line of a list: who / what on the left, actions on the right (wrapping under it on a narrow screen). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ListRow(title: String, subtitle: String? = null, mono: Boolean = false, right: (@Composable RowScope.() -> Unit)? = null) {
    val t = LocalKit.current.t
    val shape = RoundedCornerShape(12.dp)
    FlowRow(
        Modifier
            .fillMaxWidth()
            .background(t.card, shape)
            .border(1.dp, t.border, shape)
            .padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).widthIn(min = 140.dp)) {
            Text(title, color = t.text, style = if (mono) KitText.mono.copy(fontSize = 14.sp, fontWeight = FontWeight.SemiBold) else TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold))
            if (subtitle != null) Text(subtitle, color = t.muted, style = KitText.hint)
        }
        if (right != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, content = right)
    }
}

@Composable
fun Loading(text: String) {
    val t = LocalKit.current.t
    Row(
        Modifier.padding(vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(Modifier.size(20.dp), color = t.primary, strokeWidth = 2.5.dp)
        Text(text, color = t.muted, style = KitText.body)
    }
}

/** The waiting room's breathing circle (still when the system turns animations off). */
@Composable
fun Pulse() {
    val t = LocalKit.current.t
    val context = LocalContext.current
    val still = remember { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    val transition = rememberInfiniteTransition(label = "pulse")
    val scale by transition.animateFloat(0.9f, 1f, infiniteRepeatable(tween(800), RepeatMode.Reverse), label = "scale")
    val s = if (still) 1f else scale
    Box(
        Modifier
            .padding(vertical = 8.dp)
            .size(64.dp)
            .scale(s)
            .alpha(0.55f + (s - 0.9f) * 4f)
            .background(t.primary, CircleShape),
    )
}

@Composable
fun KeyValue(rows: List<Pair<String, String>>) {
    val t = LocalKit.current.t
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for ((k, v) in rows) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(k, color = t.muted, style = KitText.hint, modifier = Modifier.width(72.dp))
                Text(v, color = t.text, style = KitText.hint, modifier = Modifier.weight(1f))
            }
        }
    }
}

/** A − value + control for numbers and times (no native picker needed). */
@Composable
fun Stepper(
    label: String,
    value: Int,
    onChange: (Int) -> Unit,
    display: String? = null,
    step: Int = 1,
    min: Int = Int.MIN_VALUE,
    max: Int = Int.MAX_VALUE,
    disabled: Boolean = false,
) {
    val t = LocalKit.current.t
    fun set(v: Int) = onChange(v.coerceIn(min, max))
    @Composable
    fun StepButton(icon: String, next: Int, can: Boolean) {
        val interaction = remember { MutableInteractionSource() }
        val pressed by interaction.collectIsPressedAsState()
        val shape = RoundedCornerShape(12.dp)
        Box(
            Modifier
                .size(44.dp)
                .alpha(if (disabled || !can) 0.4f else 1f)
                .background(if (pressed) t.surface else t.card, shape)
                .border(1.dp, t.border, shape)
                .clickable(interactionSource = interaction, indication = null, enabled = !disabled && can, role = Role.Button) { set(next) }
                .semantics { contentDescription = "${if (icon == "minus") "Less" else "More"}: $label" },
            contentAlignment = Alignment.Center,
        ) { KitIcon(icon, size = 18.dp, color = t.text) }
    }
    Column(Modifier.alpha(if (disabled) 0.55f else 1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, color = t.text, style = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold))
        Row(
            Modifier.semantics(mergeDescendants = false) { stateDescription = display ?: value.toString() },
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            StepButton("minus", value - step, value - step >= min)
            Text(
                display ?: value.toString(), color = t.text, textAlign = TextAlign.Center,
                style = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold), modifier = Modifier.widthIn(min = 72.dp),
            )
            StepButton("plus", value + step, value + step <= max)
        }
    }
}

/** A square tile with an icon on a soft tint (feature cards, the problem panels). */
@Composable
fun IconTile(icon: String, size: Dp = 44.dp, radius: Dp = 12.dp, background: Color? = null, color: Color? = null, iconSize: Dp = 22.dp) {
    val t = LocalKit.current.t
    Box(
        Modifier.size(size).background(background ?: t.primarySoft, RoundedCornerShape(radius)),
        contentAlignment = Alignment.Center,
    ) { KitIcon(icon, size = iconSize, color = color ?: t.link) }
}

/** A centred spinner with a line of text, for screens that wait for one answer. */
@Composable
fun CenteredLoading(text: String) {
    val t = LocalKit.current.t
    Box(Modifier.fillMaxSize().background(t.bg), contentAlignment = Alignment.Center) { Loading(text) }
}
