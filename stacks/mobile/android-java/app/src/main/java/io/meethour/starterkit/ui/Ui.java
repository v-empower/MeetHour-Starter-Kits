// Building blocks in the theme's colours: the Android versions of the web kit's .card, .btn, .badge, .alert, .chip ...
// (the same sizes as the React Native app's components/ui.tsx). Everything is built in code from the theme tokens, so a
// theme or light/dark change is one rebuild.
package io.meethour.starterkit.ui;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import io.meethour.starterkit.kit.Tokens;

import java.util.List;
import java.util.function.Consumer;
import java.util.function.IntConsumer;

public final class Ui {
    public final Context c;
    public final Tokens t;

    public Ui(Context c, Tokens t) {
        this.c = c;
        this.t = t;
    }

    public int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics()));
    }

    public static int color(String hex) {
        return Tokens.argb(hex);
    }

    // ---- Layout ---------------------------------------------------------------------------------------------------

    private Drawable spacer(int gapDp, boolean vertical) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(0);
        d.setSize(vertical ? 1 : dp(gapDp), vertical ? dp(gapDp) : 1);
        return d;
    }

    /** A vertical stack with gapDp between its children. */
    public LinearLayout column(int gapDp) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        if (gapDp > 0) {
            l.setDividerDrawable(spacer(gapDp, true));
            l.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
        }
        return l;
    }

    /** A horizontal row (centred vertically) with gapDp between its children. */
    public LinearLayout row(int gapDp) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        if (gapDp > 0) {
            l.setDividerDrawable(spacer(gapDp, false));
            l.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
        }
        return l;
    }

    public FlowLayout flow(int gapDp) {
        return new FlowLayout(c, dp(gapDp), dp(gapDp));
    }

    public static LinearLayout.LayoutParams matchWrap() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    public static LinearLayout.LayoutParams wrap() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    /** Takes the rest of a row. */
    public static LinearLayout.LayoutParams fill() {
        return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
    }

    public static <V extends View> V add(ViewGroup parent, V child) {
        parent.addView(child);
        return child;
    }

    public static <V extends View> V add(ViewGroup parent, V child, ViewGroup.LayoutParams lp) {
        parent.addView(child, lp);
        return child;
    }

    public GradientDrawable rounded(String fill, String stroke, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(radiusDp));
        d.setColor(fill == null ? 0 : color(fill));
        if (stroke != null) d.setStroke(dp(1), color(stroke));
        return d;
    }

    public GradientDrawable rounded(int fill, int stroke, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(radiusDp));
        d.setColor(fill);
        if (stroke != 0) d.setStroke(dp(1), stroke);
        return d;
    }

    // ---- Text -----------------------------------------------------------------------------------------------------

    public TextView text(String s, float sp, String colorHex, boolean bold) {
        TextView v = new TextView(c);
        v.setText(s);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setTextColor(color(colorHex));
        v.setLineSpacing(0, 1.15f);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }

    public TextView h1(String s) {
        return heading(text(s, 26, t.text, true));
    }

    public TextView h2(String s) {
        return heading(text(s, 20, t.text, true));
    }

    /** Marks a title as a heading for screen readers (Android 9 and newer). */
    public static TextView heading(TextView v) {
        if (android.os.Build.VERSION.SDK_INT >= 28) v.setAccessibilityHeading(true);
        return v;
    }

    public TextView h3(String s) {
        TextView v = text(s, 17, t.text, true);
        v.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return v;
    }

    public TextView body(String s) {
        return text(s, 16, t.text, false);
    }

    public TextView muted(String s) {
        return text(s, 16, t.muted, false);
    }

    public TextView small(String s) {
        return text(s, 14, t.muted, false);
    }

    public TextView mono(String s) {
        TextView v = text(s, 13, t.text, false);
        v.setTypeface(Typeface.MONOSPACE);
        v.setTextIsSelectable(true);
        return v;
    }

    public TextView link(String s, Runnable onClick) {
        TextView v = text(s, 14, t.link, true);
        v.setPadding(0, dp(6), 0, dp(6));
        v.setOnClickListener(x -> onClick.run());
        return v;
    }

    // ---- Containers -----------------------------------------------------------------------------------------------

    /** A card (tone "card", "surface" or "danger"). */
    public LinearLayout card(String tone) {
        LinearLayout l = column(10);
        String bg = "surface".equals(tone) ? t.surface : "danger".equals(tone) ? t.dangerSurface : t.card;
        String border = "danger".equals(tone) ? t.danger : t.border;
        l.setBackground(rounded(bg, border, 16));
        l.setPadding(dp(18), dp(18), dp(18), dp(18));
        return l;
    }

    public LinearLayout card() {
        return card("card");
    }

    // ---- Controls -------------------------------------------------------------------------------------------------

    /** A button: "primary", "secondary", "ghost" or "onDark". */
    public Button button(String title, String variant, View.OnClickListener onClick) {
        return makeButton(title, variant, false, onClick);
    }

    public Button button(String title, View.OnClickListener onClick) {
        return makeButton(title, "primary", false, onClick);
    }

    public Button smallButton(String title, String variant, View.OnClickListener onClick) {
        return makeButton(title, variant, true, onClick);
    }

    private Button makeButton(String title, String variant, boolean small, View.OnClickListener onClick) {
        int bg, pressed, fg, border;
        switch (variant) {
            case "secondary":
                bg = 0; pressed = color(t.primarySoft); fg = color(t.link); border = color(t.link);
                break;
            case "ghost":
                bg = color(t.card); pressed = color(t.surface); fg = color(t.text); border = color(t.border);
                break;
            case "onDark":
                bg = 0; pressed = 0x24ffffff; fg = 0xffffffff; border = 0xffffffff;
                break;
            default:
                bg = color(t.primary); pressed = color(t.primaryHover); fg = color(t.onPrimary); border = color(t.primary);
        }
        float radius = small ? 10 : 12;
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] {android.R.attr.state_pressed}, rounded(pressed, border, radius));
        states.addState(new int[] {}, rounded(bg, border, radius));
        Button b = new Button(c);
        b.setText(title);
        b.setAllCaps(false);
        b.setBackground(states);
        b.setStateListAnimator(null);
        b.setTextColor(fg);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, small ? 14 : 16);
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(small ? 38 : 48));
        b.setMinimumHeight(dp(small ? 38 : 48));
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(small ? 12 : 18), dp(small ? 6 : 10), dp(small ? 12 : 18), dp(small ? 6 : 10));
        if (onClick != null) b.setOnClickListener(onClick);
        return b;
    }

    /** "Please wait…" and dimmed while busy; the title again after. */
    public static void busy(Button b, boolean busy, String title) {
        b.setEnabled(!busy);
        b.setAlpha(busy ? 0.55f : 1f);
        b.setText(busy ? "Please wait…" : title);
    }

    public static void enabled(View v, boolean on) {
        v.setEnabled(on);
        v.setAlpha(on ? 1f : 0.55f);
    }

    /** A labelled text field; onChange hears every edit. */
    public LinearLayout field(String label, String value, int inputType, Consumer<String> onChange) {
        LinearLayout box = column(6);
        TextView l = text(label, 14, t.text, true);
        box.addView(l);
        EditText e = new EditText(c);
        e.setText(value);
        e.setInputType(inputType);
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        e.setTextColor(color(t.text));
        e.setHintTextColor(color(t.muted));
        e.setBackground(rounded(t.card, t.border, 12));
        e.setPadding(dp(12), dp(10), dp(12), dp(10));
        e.setMinHeight(dp(48));
        e.setContentDescription(label);
        if ((inputType & InputType.TYPE_TEXT_FLAG_MULTI_LINE) != 0) {
            e.setMinLines(3);
            e.setGravity(Gravity.TOP | Gravity.START);
        } else {
            e.setSingleLine(true);
        }
        e.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                if (onChange != null) onChange.accept(s.toString());
            }
        });
        box.addView(e, matchWrap());
        box.setTag(e);
        return box;
    }

    /** The EditText inside a field(). */
    public static EditText input(LinearLayout field) {
        return (EditText) field.getTag();
    }

    /** A small pill: "neutral", "wait" or "live". */
    public TextView badge(String text, String tone) {
        String bg = "wait".equals(tone) ? t.waitBg : "live".equals(tone) ? t.liveBg : t.surface;
        String fg = "wait".equals(tone) ? t.waitText : "live".equals(tone) ? t.liveText : t.text;
        String border = "wait".equals(tone) ? t.waitBorder : "live".equals(tone) ? t.liveBorder : t.border;
        TextView v = text(text, 13, fg, true);
        v.setBackground(rounded(bg, border, 999));
        v.setPadding(dp(10), dp(2), dp(10), dp(3));
        return v;
    }

    /** A notice: "info" or "error". */
    public LinearLayout alert(String text, String tone) {
        boolean error = "error".equals(tone);
        LinearLayout l = row(10);
        l.setGravity(Gravity.TOP);
        l.setBackground(rounded(error ? t.dangerSurface : t.surface, error ? t.danger : t.border, 12));
        l.setPadding(dp(12), dp(12), dp(12), dp(12));
        TextView mark = text(error ? "!" : "✓", 15, error ? t.dangerText : t.link, true);
        l.addView(mark);
        TextView body = text(text, 16, error ? t.dangerText : t.text, false);
        l.addView(body, fill());
        l.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        l.setContentDescription(text);
        return l;
    }

    /** A selectable pill (a day, a time). */
    public LinearLayout chip(String label, String sub, boolean selected, boolean enabled, boolean strike, Runnable onClick) {
        LinearLayout l = column(0);
        l.setGravity(Gravity.CENTER);
        String fg = selected ? t.onPrimary : t.text;
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] {android.R.attr.state_pressed}, rounded(selected ? t.primary : t.surface, selected ? t.primary : t.border, 12));
        states.addState(new int[] {}, rounded(selected ? t.primary : t.card, selected ? t.primary : t.border, 12));
        l.setBackground(states);
        l.setMinimumHeight(dp(40));
        l.setMinimumWidth(dp(76));
        l.setPadding(dp(12), dp(6), dp(12), dp(6));
        if (sub != null) {
            TextView s = text(sub, 12, fg, false);
            s.setAlpha(0.85f);
            s.setGravity(Gravity.CENTER);
            l.addView(s);
        }
        TextView main = text(label, 15, fg, true);
        main.setGravity(Gravity.CENTER);
        if (strike) main.setPaintFlags(main.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        l.addView(main);
        l.setClickable(enabled);
        l.setFocusable(enabled);
        l.setAlpha(enabled ? 1f : 0.45f);
        l.setSelected(selected);
        l.setContentDescription((sub != null ? sub + " " : "") + label + (enabled ? "" : ", taken") + (selected ? ", selected" : ""));
        if (enabled && onClick != null) l.setOnClickListener(v -> onClick.run());
        return l;
    }

    /** Days in a row that scrolls sideways. */
    public HorizontalScrollView sideways(View child) {
        HorizontalScrollView h = new HorizontalScrollView(c);
        h.setHorizontalScrollBarEnabled(false);
        h.addView(child);
        return h;
    }

    public LinearLayout keyValue(List<String[]> rows) {
        LinearLayout l = column(6);
        for (String[] r : rows) {
            LinearLayout line = row(14);
            line.setGravity(Gravity.TOP);
            TextView k = text(r[0], 14, t.muted, false);
            line.addView(k, new LinearLayout.LayoutParams(dp(78), ViewGroup.LayoutParams.WRAP_CONTENT));
            line.addView(text(r[1], 14, t.text, false), fill());
            l.addView(line, matchWrap());
        }
        return l;
    }

    public LinearLayout loading(String text) {
        LinearLayout l = row(10);
        l.setPadding(0, dp(12), 0, dp(12));
        ProgressBar p = new ProgressBar(c);
        p.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(color(t.primary)));
        l.addView(p, new LinearLayout.LayoutParams(dp(24), dp(24)));
        l.addView(muted(text));
        l.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        return l;
    }

    /** One line of a list: who / what on the left, actions under it. */
    public LinearLayout listRow(String title, String subtitle, View... right) {
        LinearLayout l = column(10);
        l.setBackground(rounded(t.card, t.border, 12));
        l.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout texts = column(2);
        texts.addView(text(title, 16, t.text, true));
        if (subtitle != null && !subtitle.isEmpty()) texts.addView(text(subtitle, 14, t.muted, false));
        l.addView(texts, matchWrap());
        if (right.length > 0) {
            FlowLayout actions = flow(8);
            for (View v : right) if (v != null) actions.addView(v);
            if (actions.getChildCount() > 0) l.addView(actions, matchWrap());
        }
        return l;
    }

    /** The waiting room's breathing circle. */
    public View pulse() {
        View v = new View(c);
        v.setBackground(rounded(t.primary, null, 32));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(64), dp(64));
        lp.topMargin = dp(8);
        lp.bottomMargin = dp(8);
        v.setLayoutParams(lp);
        ObjectAnimator a = ObjectAnimator.ofFloat(v, View.ALPHA, 0.55f, 0.95f);
        a.setDuration(800);
        a.setRepeatMode(ValueAnimator.REVERSE);
        a.setRepeatCount(ValueAnimator.INFINITE);
        v.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            @Override public void onViewAttachedToWindow(View view) { a.start(); }
            @Override public void onViewDetachedFromWindow(View view) { a.cancel(); }
        });
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return v;
    }

    /** − value + (quantity, minutes, start time). */
    public LinearLayout stepper(String label, int value, int min, int max, int step, String display, IntConsumer onChange) {
        LinearLayout box = column(6);
        box.addView(text(label, 14, t.text, true));
        LinearLayout r = row(10);
        TextView shown = text(display != null ? display : String.valueOf(value), 17, t.text, true);
        shown.setGravity(Gravity.CENTER);
        shown.setMinWidth(dp(64));
        Button minus = smallButton("−", "ghost", null);
        Button plus = smallButton("+", "ghost", null);
        minus.setContentDescription("Less " + label.toLowerCase());
        plus.setContentDescription("More " + label.toLowerCase());
        enabled(minus, value > min);
        enabled(plus, value < max);
        minus.setOnClickListener(v -> onChange.accept(Math.max(min, value - step)));
        plus.setOnClickListener(v -> onChange.accept(Math.min(max, value + step)));
        r.addView(minus, new LinearLayout.LayoutParams(dp(48), dp(42)));
        r.addView(shown);
        r.addView(plus, new LinearLayout.LayoutParams(dp(48), dp(42)));
        box.addView(r);
        return box;
    }
}
