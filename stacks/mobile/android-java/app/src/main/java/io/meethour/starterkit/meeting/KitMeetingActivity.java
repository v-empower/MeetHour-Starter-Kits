// The meeting screen: the Meet Hour SDK's MeetHourActivity (the whole meeting, pre-join page included) with the kit's
// slim bar above it, like the web kit's meeting bar: the title, "Connecting…" or the demo meeting's end time, a notice
// (the silent observer's "visible to others" in demo mode), a Shop button (live shopping, fundraising) and Leave.
// Leaving, from the bar or from the meeting's own hang-up button, closes it; the screen behind shows the ended screen.
// The SDK sends its events with LocalBroadcastManager (deprecated in AndroidX, still how the SDK talks).
package io.meethour.starterkit.meeting;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.localbroadcastmanager.content.LocalBroadcastManager;

import go.meethour.io.MeetHourSDK.android.BroadcastEvent;
import go.meethour.io.MeetHourSDK.android.MeetHourActivity;
import io.meethour.starterkit.ui.ShopActivity;

import java.util.HashMap;

@SuppressWarnings("deprecation")
public class KitMeetingActivity extends MeetHourActivity {
    static final String EXTRA_TITLE = "kit.title";
    static final String EXTRA_LEAVE = "kit.leave";
    static final String EXTRA_NOTICE = "kit.notice";
    static final String EXTRA_SHOP = "kit.shop";
    static final String EXTRA_SUB = "kit.sub";

    private TextView sub;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable slow = () -> {
        if (sub != null && sub.getTag() == null) sub.setText("This is taking longer than usual…");
    };

    private final BroadcastReceiver readyToClose = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            MeetingState.ended(null);
            finish();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        addBar();
        LocalBroadcastManager.getInstance(this).registerReceiver(readyToClose, new IntentFilter(BroadcastEvent.Type.READY_TO_CLOSE.getAction()));
        handler.postDelayed(slow, 20000);
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(slow);
        LocalBroadcastManager.getInstance(this).unregisterReceiver(readyToClose);
        super.onDestroy();
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private TextView text(String s, float sp, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }

    private TextView barButton(String label, boolean red, View.OnClickListener onClick) {
        TextView b = text(label, 15, 0xffffffff, true);
        b.setGravity(Gravity.CENTER);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setCornerRadius(dp(10));
        if (red) bg.setColor(0xffdc2626);
        else bg.setStroke(dp(1), 0xffffffff);
        b.setBackground(bg);
        b.setPadding(dp(14), dp(8), dp(14), dp(8));
        b.setMinHeight(dp(40));
        b.setClickable(true);
        b.setFocusable(true);
        b.setContentDescription(label);
        b.setOnClickListener(onClick);
        return b;
    }

    /** The bar sits above the meeting, not over it: the SDK takes all touches inside its own view. */
    private void addBar() {
        Intent in = getIntent();
        String title = in.getStringExtra(EXTRA_TITLE);
        String leave = in.getStringExtra(EXTRA_LEAVE);
        String notice = in.getStringExtra(EXTRA_NOTICE);
        String shop = in.getStringExtra(EXTRA_SHOP);
        String subText = in.getStringExtra(EXTRA_SUB);

        ViewGroup content = findViewById(android.R.id.content);
        if (content == null || content.getChildCount() == 0) return;
        View meeting = content.getChildAt(0);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(0xff0b1220);
        bar.setPadding(dp(16), dp(6), dp(16), dp(8));
        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView t = text(title == null ? "" : title, 16, 0xffffffff, true);
        t.setSingleLine(true);
        texts.addView(t);
        sub = text(subText != null ? subText : "Connecting…", 13, 0xffcbd5e1, false);
        if (subText != null) sub.setTag("fixed");
        texts.addView(sub);
        if (notice != null) {
            TextView n = text(notice, 13, 0xfffde68a, true);
            n.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            texts.addView(n);
        }
        bar.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (shop != null) {
            TextView s = barButton(shop, false, v -> startActivity(new Intent(this, ShopActivity.class)));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.leftMargin = dp(12);
            bar.addView(s, lp);
        }
        TextView l = barButton(leave == null ? "Leave" : leave, true, v -> leaveMeeting());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.leftMargin = dp(12);
        bar.addView(l, lp);

        content.addView(bar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));
        bar.addOnLayoutChangeListener((v, left, top, right, bottom, ol, ot, or, ob) -> {
            ViewGroup.LayoutParams p = meeting.getLayoutParams();
            if (p instanceof ViewGroup.MarginLayoutParams && ((ViewGroup.MarginLayoutParams) p).topMargin != bottom - top) {
                ((ViewGroup.MarginLayoutParams) p).topMargin = bottom - top;
                meeting.setLayoutParams(p);
            }
        });
    }

    private void leaveMeeting() {
        MeetingState.ended(null);
        try {
            leave();
        } catch (RuntimeException ignored) {
            // finishing the activity leaves the meeting too
        }
        finish();
    }

    @Override
    protected void onConferenceJoined(HashMap<String, Object> data) {
        super.onConferenceJoined(data);
        MeetingState.joined();
        if (sub != null && sub.getTag() == null) {
            sub.setTag("joined");
            sub.setVisibility(View.GONE);
        }
    }

    @Override
    protected void onConferenceTerminated(HashMap<String, Object> data) {
        super.onConferenceTerminated(data);
        Object error = data == null ? null : data.get("error");
        MeetingState.ended(error == null ? null : String.valueOf(error));
        finish();
    }
}
