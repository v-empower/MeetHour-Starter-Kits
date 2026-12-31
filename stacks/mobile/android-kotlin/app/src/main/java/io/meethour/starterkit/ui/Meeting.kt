// The meeting: opens the Meet Hour SDK's full-screen meeting (MeetingLauncher) once per join answer and shows a slim
// dark stage behind it with the title and a Leave button (the web kit's meeting bar). When the meeting closes (its own
// hang-up button, Leave, or the back button) onEnd runs and the screen moves on to the ended screen.
package io.meethour.starterkit.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.meeting.MeetingLauncher
import io.meethour.starterkit.meeting.demoEndsAt
import io.meethour.starterkit.meeting.meetHourOptions
import kotlinx.coroutines.delay

private val Stage = Color(0xFF0B1220)

@Composable
fun MeetingStage(
    join: Join,
    title: String,
    leaveLabel: String = "Leave",
    note: String? = null,
    extra: (@Composable ColumnScope.() -> Unit)? = null,
    onEnd: (error: String?) -> Unit,
) {
    val context = LocalContext.current
    var launchId by rememberSaveable(join.meetingId) { mutableLongStateOf(0L) }
    var done by remember { mutableStateOf(false) }
    var slow by remember { mutableStateOf(false) }
    val meeting by MeetingLauncher.state.collectAsState()
    val end = { error: String? ->
        if (!done) {
            done = true
            onEnd(error)
        }
    }

    LaunchedEffect(join) {
        if (launchId == 0L) launchId = MeetingLauncher.launch(context, meetHourOptions(join))
    }
    LaunchedEffect(Unit) {
        delay(20_000)
        slow = true
    }
    LaunchedEffect(meeting, launchId) {
        if (launchId != 0L && meeting.launchId == launchId && meeting.ended) end(meeting.error)
    }
    val leave = {
        MeetingLauncher.hangUp(context)
        end(null)
    }
    // Android back button: leave the meeting the same way as its own hang-up button.
    BackHandler { leave() }

    StatusBarIcons(darkBackground = true)
    val endsAt = demoEndsAt(join)
    Column(Modifier.fillMaxSize().background(Stage)) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    title, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    style = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold), modifier = Modifier.semantics { heading() },
                )
                val sub = when {
                    endsAt != null -> "Demo meeting · ends ${localClock(join.expiresAt)}"
                    !(meeting.launchId == launchId && meeting.joined) -> if (slow) "This is taking longer than usual…" else "Connecting…"
                    else -> null
                }
                if (sub != null) Text(sub, color = Color(0xFFCBD5E1), style = TextStyle(fontSize = 13.sp))
            }
            Text(
                leaveLabel,
                color = Color.White,
                style = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Bold),
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color(0xFFDC2626))
                    .clickable(role = Role.Button) { leave() }
                    .semantics { contentDescription = leaveLabel }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
        Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                KitIcon("video", size = 40.dp, color = Color(0xFFCBD5E1))
                Text(
                    "The meeting opens in the Meet Hour window. Leave it with its red button, or with Leave above.",
                    color = Color(0xFFCBD5E1), textAlign = TextAlign.Center, style = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
                )
                if (note != null) Text(note, color = Color(0xFFFDE68A), textAlign = TextAlign.Center, style = TextStyle(fontSize = 14.sp, lineHeight = 20.sp))
                extra?.invoke(this)
            }
        }
    }
}
