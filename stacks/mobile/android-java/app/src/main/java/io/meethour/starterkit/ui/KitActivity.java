// The frame every screen shares: the theme's tokens for light or dark (following the system), a header with a back
// button and the screen's title, a scrolling content column, edge-to-edge insets, polling while the screen is in front,
// and a rebuild when the kit server answers with another theme or use case.
package io.meethour.starterkit.ui;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import io.meethour.starterkit.Async;
import io.meethour.starterkit.KitApp;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Tokens;

public abstract class KitActivity extends Activity {
    protected KitApp app;
    protected Kit kit;
    protected Tokens t;
    protected Ui ui;

    protected LinearLayout root;
    protected LinearLayout header;
    protected TextView headerTitle;
    protected LinearLayout headerRight;
    protected ScrollView scroll;
    /** The screen's content column (padded, 16 dp between children, unless padded() is false). */
    protected LinearLayout content;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable onServer = this::serverChanged;
    private Runnable pollTask;
    private long pollMs;
    private boolean resumed;
    private String shownKey = "";
    protected int insetTop;
    protected int insetBottom;
    /** Screens without a header (home): the bar behind the status bar once the banner has scrolled away. */
    private View scrim;

    private final Runnable pollTick = new Runnable() {
        @Override
        public void run() {
            if (!resumed || pollTask == null) return;
            pollTask.run();
            handler.postDelayed(this, pollMs);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        app = KitApp.get();
        edgeToEdge();
        build();
    }

    /** False for screens that draw edge to edge (home's banner). */
    protected boolean padded() {
        return true;
    }

    /** False for screens without the header bar. */
    protected boolean hasHeader() {
        return true;
    }

    /** The header's title. */
    protected String title() {
        return kit.appName;
    }

    /** Builds the screen's content into `content`. Called again on a rebuild. */
    protected abstract void render();

    protected boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /** What the app shows right now (the kit server's kit, mode and payments): a change means a rebuild. */
    private String kitKey() {
        Kit k = app.kit;
        return k == null ? "" : k.theme.key + "|" + k.theme.primary + "|" + k.useCase.key + "|" + k.appName + "|" + app.mode
            + "|" + (app.payments() == null ? "-" : app.payments().provider + app.payments().mode);
    }

    private void build() {
        kit = app.kit;
        t = Tokens.of(kit.theme, isNight());
        ui = new Ui(this, t);
        shownKey = kitKey();
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Ui.color(t.bg));
        getWindow().getDecorView().setBackgroundColor(Ui.color(t.bg));
        if (hasHeader()) {
            header = ui.row(8);
            header.setPadding(ui.dp(8), insetTop + ui.dp(6), ui.dp(12), ui.dp(6));
            header.setMinimumHeight(ui.dp(56));
            header.setBackgroundColor(Ui.color(t.bg));
            TextView back = ui.text("‹", 30, t.text, false);
            back.setGravity(Gravity.CENTER);
            back.setContentDescription("Back");
            back.setOnClickListener(v -> onBackPressed());
            header.addView(back, new LinearLayout.LayoutParams(ui.dp(44), ui.dp(44)));
            headerTitle = ui.text(title(), 18, t.text, true);
            headerTitle.setMaxLines(2);
            Ui.heading(headerTitle);
            header.addView(headerTitle, Ui.fill());
            headerRight = ui.row(8);
            header.addView(headerRight);
            root.addView(header, Ui.matchWrap());
            View line = new View(this);
            line.setBackgroundColor(Ui.color(t.border));
            root.addView(line, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, ui.dp(0.5f))));
        }
        scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        content = ui.column(padded() ? 16 : 0);
        if (padded()) content.setPadding(ui.dp(20), ui.dp(20), ui.dp(20), ui.dp(40));
        scroll.addView(content, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);
        scrim = null;
        if (!hasHeader()) {
            scrim = new View(this);
            scrim.setBackgroundColor(Ui.color(t.bg));
            scrim.setAlpha(0f);
            scrim.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            ((ViewGroup) findViewById(android.R.id.content)).addView(scrim,
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, insetTop), Gravity.TOP));
            scroll.setOnScrollChangeListener((v, x, y, oldX, oldY) -> updateScrim(y));
        }
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            insetTop = insets.getSystemWindowInsetTop();
            insetBottom = insets.getSystemWindowInsetBottom();
            applyInsets();
            return insets;
        });
        statusBarIcons(hasHeader() && !t.dark);
        render();
    }

    /** Puts the system bar heights where they belong (override for screens without a header). */
    protected void applyInsets() {
        if (header != null) header.setPadding(ui.dp(8), insetTop + ui.dp(6), ui.dp(12), ui.dp(6));
        // The navigation bar, and the keyboard while it is open: the scroll area shrinks, so the field being typed in
        // stays in view.
        root.setPadding(0, 0, 0, insetBottom);
        if (scrim != null) {
            scrim.getLayoutParams().height = Math.max(1, insetTop);
            scrim.requestLayout();
        }
    }

    /** Shows the status bar's background once the content under it is no longer the dark banner. */
    private void updateScrim(int scrollY) {
        boolean show = scrollY > ui.dp(360);
        if (scrim == null || (scrim.getAlpha() > 0.5f) == show) return;
        scrim.setAlpha(show ? 0.97f : 0f);
        statusBarIcons(show && !t.dark);
    }

    /** Builds the whole screen again (a new theme, use case or mode from the kit server). */
    protected void rebuild() {
        build();
        root.requestApplyInsets();
    }

    /** The kit server answered (or stopped answering). Rebuilds when the kit changed; override for more. */
    protected void serverChanged() {
        if (!kitKey().equals(shownKey)) rebuild();
    }

    private void edgeToEdge() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    /** Dark status bar icons on a light header, light ones on dark backgrounds. */
    protected void statusBarIcons(boolean darkIcons) {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(darkIcons ? mask : 0, mask);
            }
        } else {
            View d = w.getDecorView();
            int flags = d.getSystemUiVisibility();
            flags = darkIcons ? flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            d.setSystemUiVisibility(flags);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        app.addListener(onServer);
        if (!kitKey().equals(shownKey)) rebuild();
        if (pollTask != null) {
            handler.removeCallbacks(pollTick);
            handler.post(pollTick);
        }
    }

    @Override
    protected void onPause() {
        resumed = false;
        app.removeListener(onServer);
        handler.removeCallbacks(pollTick);
        super.onPause();
    }

    /** Run task now and every ms while this screen is in front. */
    protected void poll(Runnable task, long ms) {
        pollTask = task;
        pollMs = ms;
        handler.removeCallbacks(pollTick);
        if (resumed) handler.post(pollTick);
    }

    protected void stopPolling() {
        pollTask = null;
        handler.removeCallbacks(pollTick);
    }

    /** A kit API call in the background; the answer is dropped when the screen has gone. */
    protected <T> void call(Async.Call<T> c, Async.Done<T> ok, Async.Failed failed) {
        Async.run(c, v -> {
            if (!isFinishing() && !isDestroyed() && ok != null) ok.ok(v);
        }, e -> {
            if (!isFinishing() && !isDestroyed() && failed != null) failed.error(e);
        });
    }

    // ---- Navigation -----------------------------------------------------------------------------------------------

    public static Intent intent(Activity from, Class<?> to, String... extras) {
        Intent i = new Intent(from, to);
        for (int k = 0; k + 1 < extras.length; k += 2) if (extras[k + 1] != null) i.putExtra(extras[k], extras[k + 1]);
        return i;
    }

    /** Opens a screen on top of this one. */
    protected void go(Class<?> to, String... extras) {
        startActivity(intent(this, to, extras));
    }

    /** Opens a screen in place of this one. */
    protected void replace(Class<?> to, String... extras) {
        startActivity(intent(this, to, extras));
        finish();
    }

    /** Back to that screen when it is open further down (dropping the screens above it), else a new one; this one closes. */
    protected void toTop(Class<?> to, String... extras) {
        Intent i = intent(this, to, extras);
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(i);
        finish();
    }

    /** Back to the home screen (dropping the screens above it). */
    protected void home() {
        Intent i = new Intent(this, HomeActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(i);
        finish();
    }

    /** Back to the host dashboard (dropping the screens above it). */
    protected void hostDashboard() {
        Intent i = new Intent(this, HostActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(i);
        finish();
    }

    protected String extra(String key) {
        String v = getIntent().getStringExtra(key);
        return v == null || v.isEmpty() ? null : v;
    }

    /** Sets the header title (once the screen knows it). */
    protected void setHeaderTitle(String s) {
        if (headerTitle != null) headerTitle.setText(s);
    }

    protected void scrollTo(View v) {
        scroll.post(() -> scroll.smoothScrollTo(0, v.getTop()));
    }

    /** Insets helper for subclasses: the WindowInsets API differs by Android version. */
    protected static int top(WindowInsets insets) {
        return insets.getSystemWindowInsetTop();
    }
}
