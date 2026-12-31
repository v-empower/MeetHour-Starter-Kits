// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// for use cases that sell, the theme's two feature sections and "How it works" (the web kit's home page).
package io.meethour.starterkit.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import io.meethour.starterkit.Async;
import io.meethour.starterkit.Store;
import io.meethour.starterkit.kit.Fill;
import io.meethour.starterkit.kit.Kit;
import io.meethour.starterkit.kit.Screens;
import io.meethour.starterkit.kit.Tokens;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;

public class HomeActivity extends KitActivity {
    private static String photoFor;
    private static Bitmap photo;

    private LinearLayout heroContent;
    private LinearLayout status;
    private ShopView shop;
    private View how;

    @Override
    protected boolean padded() {
        return false;
    }

    @Override
    protected boolean hasHeader() {
        return false;
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Back in the app: ask the kit server again (it may have started, or its .env theme may have changed).
        app.refreshServer();
        renderStatus();
        if (shop != null) shop.resumed();
    }

    @Override
    protected void serverChanged() {
        super.serverChanged();
        renderStatus();
    }

    @Override
    protected void applyInsets() {
        super.applyInsets();
        if (heroContent != null) heroContent.setPadding(ui.dp(22), insetTop + ui.dp(56), ui.dp(22), ui.dp(32));
    }

    @Override
    protected void render() {
        Screens.HomeModel m = Screens.home(kit, app.payments());
        content.addView(hero(m), Ui.matchWrap());

        status = section(null);
        content.addView(status, Ui.matchWrap());
        renderStatus();

        if (m.shop) {
            LinearLayout s = section(null);
            shop = new ShopView(this);
            s.addView(shop.view(), Ui.matchWrap());
            content.addView(s, Ui.matchWrap());
        } else {
            shop = null;
        }

        LinearLayout features = section(t.surface);
        features.addView(ui.h2(m.featuresTitle));
        features.addView(ui.muted(m.featuresText));
        for (Screens.Item f : m.features) features.addView(featureCard(f.title, f.text, "✓"), Ui.matchWrap());
        content.addView(features, Ui.matchWrap());

        LinearLayout howSection = section(null);
        howSection.setTag("how");
        howSection.addView(ui.h2("How it works"));
        howSection.addView(ui.muted(m.howText));
        for (int i = 0; i < m.steps.size(); i++) {
            howSection.addView(featureCard(m.steps.get(i)[0], m.steps.get(i)[1], String.valueOf(i + 1)), Ui.matchWrap());
        }
        content.addView(howSection, Ui.matchWrap());
        how = howSection;

        LinearLayout band = section(t.bandBg);
        band.addView(Ui.heading(ui.text(m.videoTitle, 20, t.bandText, true)));
        band.addView(ui.text(m.videoText, 16, t.bandMuted, false));
        for (Screens.Item f : m.videoFeatures) {
            LinearLayout c = ui.column(8);
            c.setBackground(ui.rounded(0x0fffffff, 0x24ffffff, 16));
            c.setPadding(ui.dp(18), ui.dp(18), ui.dp(18), ui.dp(18));
            c.addView(ui.text(f.title, 17, t.bandText, true));
            c.addView(ui.text(f.text, 16, t.bandMuted, false));
            band.addView(c, Ui.matchWrap());
        }
        band.addView(ui.text(m.summary, 16, t.bandText, false));
        band.addView(ui.button(m.cta, v -> cta(m)), Ui.matchWrap());
        content.addView(band, Ui.matchWrap());

        LinearLayout footer = ui.column(6);
        footer.setPadding(ui.dp(20), ui.dp(24), ui.dp(20), ui.dp(24));
        int year = Calendar.getInstance().get(Calendar.YEAR);
        footer.addView(ui.text("© " + year + " " + kit.appName + ("demo".equals(app.mode) ? " · Demo mode" : ""), 14, t.text, false));
        // White-label kits carry no Meet Hour credit (Screens.home).
        TextView credit = ui.small(m.credit);
        credit.setTag("credit");
        footer.addView(credit);
        footer.addView(ui.link(m.hostLink, () -> go(HostActivity.class)));
        footer.addView(ui.link("Settings: kit server address", () -> go(SettingsActivity.class)));
        content.addView(footer, Ui.matchWrap());
    }

    private void cta(Screens.HomeModel m) {
        go("book".equals(m.ctaTarget) ? BookActivity.class : HostActivity.class);
    }

    private LinearLayout section(String bg) {
        LinearLayout s = ui.column(14);
        s.setPadding(ui.dp(20), ui.dp(28), ui.dp(20), ui.dp(28));
        if (bg != null) s.setBackgroundColor(Ui.color(bg));
        return s;
    }

    private LinearLayout featureCard(String title, String text, String mark) {
        LinearLayout c = ui.card();
        boolean number = Character.isDigit(mark.charAt(0));
        TextView m = ui.text(mark, number ? 16 : 20, number ? t.onPrimary : t.link, true);
        m.setGravity(Gravity.CENTER);
        m.setBackground(number ? ui.rounded(t.primary, null, 17) : ui.rounded(t.primarySoft, null, 12));
        int size = ui.dp(number ? 34 : 44);
        c.addView(m, new LinearLayout.LayoutParams(size, size));
        c.addView(ui.h3(title));
        c.addView(ui.muted(text));
        return c;
    }

    /** The banner: the theme photo under a dark wash, with the theme colours behind it when the photo cannot load. */
    private FrameLayout hero(Screens.HomeModel m) {
        FrameLayout hero = new FrameLayout(this);
        hero.setMinimumHeight(ui.dp(420));
        GradientDrawable fallback = new GradientDrawable(GradientDrawable.Orientation.TL_BR, colors(Tokens.heroGradient(kit.theme)));
        hero.setBackground(fallback);
        ImageView image = new ImageView(this);
        image.setScaleType(ImageView.ScaleType.CENTER_CROP);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        hero.addView(image, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        loadPhoto(image);
        View wash = new View(this);
        wash.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] {0x4d000000, 0x8c000000, 0xc7000000}));
        hero.addView(wash, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        heroContent = ui.column(12);
        heroContent.setPadding(ui.dp(22), insetTop + ui.dp(56), ui.dp(22), ui.dp(32));
        if ("demo".equals(app.mode)) {
            TextView ribbon = ui.text("●  Demo mode: sample data and a 10-minute test meeting", 13, "#ffffff", false);
            ribbon.setBackground(ui.rounded(0x24ffffff, 0x4dffffff, 999));
            ribbon.setPadding(ui.dp(12), ui.dp(5), ui.dp(12), ui.dp(5));
            heroContent.addView(ribbon, Ui.wrap());
        }
        TextView kicker = ui.text(m.kicker, 13, t.kicker, true);
        kicker.setLetterSpacing(0.12f);
        heroContent.addView(kicker);
        heroContent.addView(Ui.heading(ui.text(m.title, 32, "#ffffff", true)));
        heroContent.addView(ui.text(m.lead, 17, "#f1f5f9", false));
        LinearLayout buttons = ui.column(10);
        buttons.setPadding(0, ui.dp(8), 0, 0);
        buttons.addView(ui.button(m.cta + "  →", v -> cta(m)), Ui.matchWrap());
        buttons.addView(ui.button("How it works", "onDark", v -> {
            if (how != null) scrollTo(how);
        }), Ui.matchWrap());
        heroContent.addView(buttons, Ui.matchWrap());
        hero.addView(heroContent, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        return hero;
    }

    private static int[] colors(String[] hex) {
        int[] out = new int[hex.length];
        for (int i = 0; i < hex.length; i++) out[i] = Ui.color(hex[i]);
        return out;
    }

    /** The theme photo, served by the kit's web app (kept for the session once loaded). */
    private void loadPhoto(ImageView image) {
        String url = Kit.photoUrl(kit.theme, app.apiBase());
        if (url == null || !app.loadPhotos) return;
        if (url.equals(photoFor) && photo != null) {
            image.setImageBitmap(photo);
            return;
        }
        int target = getResources().getDisplayMetrics().widthPixels;
        Async.run(() -> {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(15000);
            try (InputStream in = c.getInputStream()) {
                byte[] bytes = readAll(in);
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inSampleSize = 1;
                while (bounds.outWidth / (o.inSampleSize * 2) >= target) o.inSampleSize *= 2;
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
            } finally {
                c.disconnect();
            }
        }, bitmap -> {
            if (bitmap == null || isDestroyed()) return;
            photoFor = url;
            photo = bitmap;
            image.setImageBitmap(bitmap);
        }, e -> {
            // No photo (the kit server is down): the theme colours stay.
        });
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    /** The server problem and "Your bookings" (recent bookings on this device). */
    private void renderStatus() {
        if (status == null) return;
        status.removeAllViews();
        if ("unreachable".equals(app.server)) {
            status.addView(Problems.unreachable(this, app.serverError, app::refreshServer), Ui.matchWrap());
        } else if ("error".equals(app.server) && app.serverError != null) {
            status.addView(ui.alert(app.serverError.getMessage(), "error"), Ui.matchWrap());
        }
        List<Store.SavedBooking> recent = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (Store.SavedBooking b : app.store.bookings()) {
            Date start = Fill.parseIso(b.startsAt);
            if (start != null && start.getTime() + b.durationMin * 60_000L > now - 60 * 60_000L) recent.add(b);
        }
        if (!recent.isEmpty()) {
            LinearLayout card = ui.card();
            card.addView(ui.h2("Your " + kit.useCase.nounPlural));
            for (Store.SavedBooking b : recent) {
                LinearLayout row = ui.row(12);
                row.setBackground(ui.rounded(t.card, t.border, 12));
                row.setPadding(ui.dp(14), ui.dp(14), ui.dp(14), ui.dp(14));
                LinearLayout texts = ui.column(2);
                texts.addView(ui.h3(b.title));
                texts.addView(ui.small(Fill.formatTime(b.startsAt)));
                row.addView(texts, Ui.fill());
                row.addView(ui.text("›", 24, t.muted, false));
                row.setContentDescription(b.title + ", " + Fill.formatTime(b.startsAt));
                row.setOnClickListener(v -> go(WaitingActivity.class, "id", b.id));
                card.addView(row, Ui.matchWrap());
            }
            status.addView(card, Ui.matchWrap());
        }
        status.setVisibility(status.getChildCount() == 0 ? View.GONE : View.VISIBLE);
    }
}
